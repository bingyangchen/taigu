import logging
import math
import re
from collections import defaultdict
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from datetime import timezone as stdlib_timezone
from itertools import count
from threading import BoundedSemaphore, Condition, Lock
from time import monotonic, sleep
from typing import NamedTuple

import requests
import urllib3
from django.db import connection, connections, transaction
from django.db.models import BigIntegerField, Max
from django.db.models.functions import Coalesce, Greatest
from django.utils import timezone
from pyquery import PyQuery
from requests import ConnectTimeout, ReadTimeout, RequestException

from main.core.data_change import append_data_change_log
from main.core.models import DataChangeLog
from main.market import Frequency, Market, SecurityType, ThirdPartyApi
from main.market.cache import IntradayPricesCacheManager
from main.market.models import (
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    MaterialFact,
    NowInMicroseconds,
    Security,
    StockPricePerMinute,
)
from main.trade_record.models import TradeRecord

logger = logging.getLogger(__name__)
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

_INDEX_ID_TO_MARKET_ID = {"t00": Market.TSE, "o00": Market.OTC}
_HISTORY_RETENTION = timedelta(days=365)
_MATERIAL_FACT_RETENTION = timedelta(days=30)
_TAIWAN_TIMEZONE = stdlib_timezone(timedelta(hours=8))
_MARKET_CLOSE_MINUTE = 270  # 13:30, counted in minutes after the 09:00 open

_TWSE_NO_DATA_MESSAGE = "沒有符合條件的資料"

# TWSE blocks clients that send requests too fast. Its realtime API allows 3
# requests in 5 seconds; the commands that fetch past data stay below that.
_PAST_DATA_REQUEST_INTERVAL_SECONDS = 2
_BUSINESS_REQUEST_INTERVAL_SECONDS = 1.5


# Seen in dev from TWSE's realtime API: a request for 145, 150, or 160 symbols gets
# data for each; one for 180 to 270 symbols gets HTTP 200 with rtcode 9999 and no
# data; one for 285 symbols, a 4,114-character URL, gets HTTP 414. A larger batch
# would save at most one request per round. Full discussion in
# docs/plans/archive/0027-realtime-quotes-every-30-seconds.md.
_REALTIME_BATCH_SIZE = 145
# The realtime API allows 3 requests in 5 seconds. A round of the 2,432 symbols in
# dev, 17 requests, takes about 28 seconds, almost all of it spent waiting between
# requests, so the next round starts right after it (MKT-R1).
_REALTIME_REQUEST_INTERVAL_SECONDS = 1.7
# (connect, read) in seconds. A slow response never overwrites newer quotes
# (MKT-R1), so these no longer need to end a round within a minute; a longer wait
# holds a thread and a connection for each request waiting on a reply, and these
# keep them to about 72. Full discussion in
# docs/plans/archive/0027-realtime-quotes-every-30-seconds.md.
_REALTIME_REQUEST_TIMEOUT_SECONDS = (30, 90)
# Enough threads that a request seldom waits for one: a request that does is sent
# late, and the next one an interval after it, so the rate limit still holds.
_REALTIME_MAX_REQUESTS_IN_FLIGHT = (
    math.ceil(
        sum(_REALTIME_REQUEST_TIMEOUT_SECONDS) / _REALTIME_REQUEST_INTERVAL_SECONDS
    )
    + 1
)
_REALTIME_DB_CONNECTION_COUNT = 4
_REALTIME_FETCH_END = time(14, 0)
_TWSE_REALTIME_OK = "0000"


class _RealtimeBatchState:
    """When the fetch that last wrote each record of a batch was sent, so that a
    response to an earlier request never overwrites what a later one wrote
    (MKT-R1). Keeping the times in memory relies on the constraint recorded under
    "Scheduler 執行的 Cron Job" in docs/specs/architecture.md.
    """

    def __init__(self) -> None:
        self.lock = Lock()
        self._sent_at_by_record: dict[tuple, datetime] = {}

    def is_newer(self, record: tuple, sent_at: datetime) -> bool:
        last_sent_at = self._sent_at_by_record.get(record)
        return last_sent_at is None or sent_at > last_sent_at

    def mark_written(self, records: Iterable[tuple], sent_at: datetime) -> None:
        for record in records:
            self._sent_at_by_record[record] = sent_at


class RealtimeQuoteFetcher:
    """Fetches the realtime quotes of the two indexes and every security not
    delisted from TWSE, one batch of symbols per request, and stores them.
    """

    def __init__(self) -> None:
        securities = Security.objects.filter(
            market__isnull=False, is_delisted=False
        ).values("pk", "market")
        symbols = [
            f"{market_id}_{index_id}.tw"
            for index_id, market_id in _INDEX_ID_TO_MARKET_ID.items()
        ] + [f"{x['market']}_{x['pk']}.tw" for x in securities]
        self.batches = [
            symbols[i : i + _REALTIME_BATCH_SIZE]
            for i in range(0, len(symbols), _REALTIME_BATCH_SIZE)
        ]
        self._states = [_RealtimeBatchState() for _ in self.batches]
        self._db_semaphore = BoundedSemaphore(_REALTIME_DB_CONNECTION_COUNT)

    def request(self, batch_index: int) -> requests.Response:
        url = f"{ThirdPartyApi.realtime['stock']}{'|'.join(self.batches[batch_index])}"
        # Not verifying certificates keeps a request waiting on a reply at about
        # 55 KB instead of 0.72 MB in dev, since verifying loads the CA certificates
        # for every connection. Full discussion in
        # docs/plans/archive/0027-realtime-quotes-every-30-seconds.md.
        return requests.get(
            url,
            timeout=_REALTIME_REQUEST_TIMEOUT_SECONDS,
            verify=False,  # noqa: S501
        )

    def store(
        self, batch_index: int, sent_at: datetime, response: requests.Response
    ) -> None:
        """`sent_at` is when the request was sent, which decides what the quotes
        may overwrite and which intraday points they go to (MKT-R1, MKT-R5,
        MKT-R6).
        """
        response.raise_for_status()
        json_data = response.json()
        if json_data.get("rtcode") != _TWSE_REALTIME_OK:
            raise ValueError(
                f"rtcode {json_data.get('rtcode')}: {json_data.get('rtmessage')}"
            )

        state = self._states[batch_index]
        with state.lock, self._db_semaphore:
            self._store_rows(json_data["msgArray"], sent_at, state)

    def _store_rows(
        self, rows: list[dict], sent_at: datetime, state: _RealtimeBatchState
    ) -> None:
        today = sent_at.date()
        minutes_after_opening = _get_minutes_after_opening(sent_at)
        intraday_slot_number = _get_intraday_five_minute_slot(sent_at)
        quotes: list[Security] = []
        stock_points: list[StockPricePerMinute] = []
        for row in rows:
            try:
                security_id = row["c"]
                if not security_id:
                    continue

                date_ = datetime.strptime(row["d"], "%Y%m%d").date()
                if date_ != today:
                    continue

                yesterday_price = _parse_quote_price(row.get("y")) or 0.0
                if (market_id := _INDEX_ID_TO_MARKET_ID.get(security_id)) is not None:
                    # An index takes only the value TWSE reports (MKT-R5). The stock
                    # fallback of MKT-R2 would end at yesterday's close, because an
                    # index quote has only "z" and "y" (seen in the TWSE realtime
                    # API), and overwrite the closing point.
                    index_value = _parse_quote_price(row.get("z"))
                    index_point = ("index_point", market_id, minutes_after_opening)
                    if (
                        index_value is not None
                        and minutes_after_opening is not None
                        and state.is_newer(index_point, sent_at)
                    ):
                        _store_market_index_per_minute(
                            market_id=market_id,
                            date_=date_,
                            minutes_after_opening=minutes_after_opening,
                            price=index_value,
                            fluct_price=round(index_value - yesterday_price, 2),
                        )
                        state.mark_written([index_point], sent_at)
                    continue

                price = _determine_price(row)
                if price is None:
                    continue

                fluct_price = round(price - yesterday_price, 2)
                if state.is_newer(("quote", security_id), sent_at):
                    lots = row.get("v")
                    quotes.append(
                        Security(
                            pk=security_id,
                            quote_date=date_,
                            quantity=int(lots) * 1000 if lots not in (None, "-") else 0,
                            price=price,
                            fluct_price=fluct_price,
                        )
                    )
                if intraday_slot_number is not None and state.is_newer(
                    ("stock_point", security_id, intraday_slot_number), sent_at
                ):
                    stock_points.append(
                        StockPricePerMinute(
                            security_id=security_id,
                            date=date_,
                            number=intraday_slot_number,
                            price=price,
                            fluct_price=fluct_price,
                        )
                    )
            except Exception as e:
                logger.error(f"<{type(e).__name__}>: {e}")
                logger.error(f"Row: {row}")
                continue

        Security.objects.bulk_update(
            quotes, ["quote_date", "quantity", "price", "fluct_price"]
        )
        state.mark_written([("quote", quote.pk) for quote in quotes], sent_at)
        _bulk_store_security_price_per_minute(stock_points)
        state.mark_written(
            [
                ("stock_point", point.security_id, point.number)
                for point in stock_points
            ],
            sent_at,
        )


class _RequestSlots:
    """Caps the requests in flight, and counts them."""

    def __init__(self, limit: int) -> None:
        self._condition = Condition()
        self._limit = limit
        self._in_flight = 0

    def take(self) -> int:
        """Waits for a free slot and returns the requests in flight with it."""
        with self._condition:
            self._condition.wait_for(lambda: self._in_flight < self._limit)
            self._in_flight += 1
            return self._in_flight

    def give_back(self) -> None:
        with self._condition:
            self._in_flight -= 1
            self._condition.notify()


class _RealtimeRound:
    """Tallies one round's requests and logs them once every request has ended."""

    def __init__(self, number: int) -> None:
        self._lock = Lock()
        self._number = number
        self._first_sent_at: datetime | None = None
        self._last_sent_at: datetime | None = None
        self._sent = 0
        self._most_in_flight = 0
        self._ended = 0
        self._is_sending = True
        self._slowest_response_seconds = 0.0
        self._connect_timeouts = 0
        self._read_timeouts = 0
        self._other_failures = 0

    def add_request(self, sent_at: datetime, in_flight: int) -> None:
        with self._lock:
            self._first_sent_at = self._first_sent_at or sent_at
            self._last_sent_at = sent_at
            self._sent += 1
            self._most_in_flight = max(self._most_in_flight, in_flight)

    def add_response(self, seconds: float) -> None:
        with self._lock:
            self._slowest_response_seconds = max(
                self._slowest_response_seconds, seconds
            )

    def add_failure(self, error: Exception) -> None:
        with self._lock:
            if isinstance(error, ConnectTimeout):
                self._connect_timeouts += 1
            elif isinstance(error, ReadTimeout):
                self._read_timeouts += 1
            else:
                self._other_failures += 1

    def end_request(self) -> None:
        with self._lock:
            self._ended += 1
            self._log_if_done()

    def end_sending(self) -> None:
        with self._lock:
            self._is_sending = False
            self._log_if_done()

    def _log_if_done(self) -> None:
        if self._is_sending or self._ended < self._sent:
            return
        if self._first_sent_at is None or self._last_sent_at is None:
            return
        logger.info(
            "Realtime round %d started at %s: %d requests sent over %.1f s, slowest "
            "response %.1f s, %d connect timeouts, %d read timeouts, %d other "
            "failures, at most %d requests in flight.",
            self._number,
            self._first_sent_at.strftime("%H:%M:%S"),
            self._sent,
            (self._last_sent_at - self._first_sent_at).total_seconds(),
            self._slowest_response_seconds,
            self._connect_timeouts,
            self._read_timeouts,
            self._other_failures,
            self._most_in_flight,
        )


def fetch_and_store_realtime_quotes() -> None:
    """Fetches round after round until 14:00 (MKT-R1) and returns once the
    requests already sent have ended. The scheduler starts it during trading hours.
    """
    fetcher = RealtimeQuoteFetcher()
    now = timezone.localtime()
    end_at = datetime.combine(now.date(), _REALTIME_FETCH_END, tzinfo=now.tzinfo)
    logger.info(
        "Fetching realtime quotes in %d batches until %s.",
        len(fetcher.batches),
        end_at.strftime("%H:%M"),
    )
    request_slots = _RequestSlots(_REALTIME_MAX_REQUESTS_IN_FLIGHT)
    next_request_at = monotonic()
    with ThreadPoolExecutor(max_workers=_REALTIME_MAX_REQUESTS_IN_FLIGHT) as executor:
        for round_number in count(1):
            round_ = _RealtimeRound(round_number)
            for batch_index in range(len(fetcher.batches)):
                sleep(max(0.0, next_request_at - monotonic()))
                in_flight = request_slots.take()
                sent_at = timezone.localtime()
                if sent_at >= end_at:
                    request_slots.give_back()
                    round_.end_sending()
                    logger.info("Stopped sending realtime requests at %s.", end_at)
                    return
                round_.add_request(sent_at, in_flight)
                executor.submit(
                    _fetch_and_store_realtime_batch,
                    fetcher,
                    batch_index,
                    sent_at,
                    round_,
                    request_slots,
                )
                next_request_at = monotonic() + _REALTIME_REQUEST_INTERVAL_SECONDS
            round_.end_sending()


def _fetch_and_store_realtime_batch(
    fetcher: RealtimeQuoteFetcher,
    batch_index: int,
    sent_at: datetime,
    round_: _RealtimeRound,
    request_slots: _RequestSlots,
) -> None:
    try:
        started_at = monotonic()
        response = fetcher.request(batch_index)
        round_.add_response(monotonic() - started_at)
        fetcher.store(batch_index, sent_at, response)
    except (ConnectTimeout, ReadTimeout) as e:
        round_.add_failure(e)
        logger.warning(
            "%s: realtime batch %d sent at %s",
            type(e).__name__,
            batch_index + 1,
            sent_at.strftime("%H:%M:%S"),
        )
    except Exception as e:
        round_.add_failure(e)
        logger.exception(
            "Failed realtime batch %d sent at %s",
            batch_index + 1,
            sent_at.strftime("%H:%M:%S"),
        )
    finally:
        connections.close_all()
        request_slots.give_back()
        round_.end_request()


def _parse_quote_price(value: str | None) -> float | None:
    if value in (None, "-") or (price := round(float(value), 2)) <= 0:
        return None
    return price


def _parse_quote_prices(value: str | None) -> list[float]:
    """Return the prices of a TWSE bid or ask list, such as "0.0000_101.5_102.0_",
    where a 0 is not a price.
    """
    if value in (None, "-"):
        return []
    return [
        round(float(price), 2)
        for price in filter(None, value.split("_"))
        if float(price) > 0
    ]


def _determine_price(row: dict) -> float | None:
    if (current_dealt_price := _parse_quote_price(row.get("z"))) is not None:
        return current_dealt_price

    ask_prices = _parse_quote_prices(row.get("a"))
    bid_prices = _parse_quote_prices(row.get("b"))
    if ask_prices and bid_prices:
        return round((min(ask_prices) + max(bid_prices)) / 2, 2)
    price_upper_bound = _parse_quote_price(row.get("u"))
    if bid_prices and price_upper_bound is not None:
        return price_upper_bound
    price_lower_bound = _parse_quote_price(row.get("w"))
    if ask_prices and price_lower_bound is not None:
        return price_lower_bound
    return _parse_quote_price(row.get("y"))


def _get_minutes_after_opening(fetched_at: datetime) -> int | None:
    """The intraday minute a fetch goes to: its time rounded to the nearest minute,
    counted from 09:00 (MKT-R5).
    """
    rounded = fetched_at + timedelta(seconds=30)
    minutes_after_opening = (rounded.hour - 9) * 60 + rounded.minute
    if minutes_after_opening < 0:
        return None

    # Every fetch after 13:30 updates the 13:30 point (MKT-R5, MKT-R6).
    return min(minutes_after_opening, _MARKET_CLOSE_MINUTE)


def _get_intraday_five_minute_slot(fetched_at: datetime) -> int | None:
    minutes_after_opening = _get_minutes_after_opening(fetched_at)
    if minutes_after_opening is None:
        return None
    return math.ceil(minutes_after_opening / 5) * 5


def _bulk_store_security_price_per_minute(
    to_store_batch: list[StockPricePerMinute],
) -> None:
    if not to_store_batch:
        return

    security_ids = list({record.security_id for record in to_store_batch})
    trading_date = to_store_batch[0].date
    with transaction.atomic():
        StockPricePerMinute.objects.filter(security_id__in=security_ids).exclude(
            date=trading_date
        ).delete()
        StockPricePerMinute.objects.bulk_create(
            to_store_batch,
            update_conflicts=True,
            update_fields=["price", "fluct_price"],
            unique_fields=["security_id", "date", "number"],
        )
    IntradayPricesCacheManager.delete_many(security_ids)


def _store_market_index_per_minute(
    market_id: str,
    date_: date,
    minutes_after_opening: int,
    price: float,
    fluct_price: float,
) -> None:
    with transaction.atomic():
        MarketIndexPerMinute.objects.filter(market=market_id).exclude(
            date=date_
        ).delete()
        MarketIndexPerMinute.objects.bulk_create(
            [
                MarketIndexPerMinute(
                    market=market_id,
                    date=date_,
                    number=minutes_after_opening,
                    price=price,
                    fluct_price=fluct_price,
                )
            ],
            update_conflicts=True,
            update_fields=["price", "fluct_price"],
            unique_fields=["market", "date", "number"],
        )
    IntradayPricesCacheManager.delete(market_id)


class _Listing(NamedTuple):
    security_id: str
    name: str
    category: str
    listing_date: date
    market: str


def update_securities() -> None:
    """Raises without changing the table when a list cannot be fetched or lists no
    security.
    """
    logger.info("Start updating securities.")
    id_to_listings: dict[str, list[_Listing]] = defaultdict(list)
    for market in Market.ALL:
        listings = _fetch_security_list(market)
        if not listings:
            raise ValueError(f"The {market} list has no securities.")
        for listing in listings:
            id_to_listings[listing.security_id].append(listing)

    tomorrow = timezone.localdate() + timedelta(days=1)
    to_update: list[Security] = []
    renamed_ids: list[str] = []
    for security in Security.objects.only("name", "market", "is_delisted"):
        listings = id_to_listings.pop(security.pk, [])
        due_listing = _get_due_listing(listings, tomorrow)
        name = (due_listing or listings[0]).name if listings else security.name
        market = due_listing.market if due_listing else security.market
        is_delisted = not listings
        if (name, market, is_delisted) == (
            security.name,
            security.market,
            security.is_delisted,
        ):
            continue
        if name != security.name:
            renamed_ids.append(security.pk)
        security.name, security.market, security.is_delisted = (
            name,
            market,
            is_delisted,
        )
        to_update.append(security)

    to_create: list[Security] = []
    for security_id, listings in id_to_listings.items():
        due_listing = _get_due_listing(listings, tomorrow)
        if due_listing is None:
            continue
        to_create.append(
            Security(
                pk=security_id,
                name=due_listing.name,
                market=due_listing.market,
                security_type=SecurityType.classify(due_listing.category, security_id),
                business=_fetch_business(security_id),
            )
        )
        sleep(_BUSINESS_REQUEST_INTERVAL_SECONDS)

    with transaction.atomic():
        Security.objects.bulk_create(to_create)
        Security.objects.bulk_update(
            to_update, ["name", "market", "is_delisted"], batch_size=500
        )
        # The frontend keeps each trade record with its security's name, so it
        # downloads the renamed securities' records again on its next sync.
        for record in TradeRecord.objects.filter(
            security_id__in=renamed_ids
        ).select_related("owner"):
            append_data_change_log(
                user=record.owner,
                subject=DataChangeLog.Subject.TRADE_RECORD,
                subject_id=record.pk,
                operation=DataChangeLog.Operation.UPSERT,
            )

    logger.info(
        "Securities updated. Added: %s. Changed: %s. Renamed: %s.",
        [security.pk for security in to_create],
        [security.pk for security in to_update],
        renamed_ids,
    )


def _get_due_listing(listings: list[_Listing], tomorrow: date) -> _Listing | None:
    due_listings = [listing for listing in listings if listing.listing_date <= tomorrow]
    return max(due_listings, key=lambda listing: listing.listing_date, default=None)


def _fetch_security_list(market: str) -> list[_Listing]:
    response = requests.get(
        ThirdPartyApi.security_list[market],
        timeout=60,
        verify=False,  # noqa: S501
    )
    response.raise_for_status()
    return _parse_security_list(response.content.decode("ms950"), market)


def _parse_security_list(html: str, market: str) -> list[_Listing]:
    """The list groups securities by 有價證券別, and a row with a single cell names the
    group below it. A security's row holds its code and its name, separated by a
    full-width space, its ISIN code, its listing date, such as 2026/12/15, and more.
    The listed list also holds the 創新板 stocks, whose 市場別 is 上市臺灣創新板.
    """
    result = []
    category = ""
    for row in PyQuery(html)("tr").items():
        cells = row("td")
        if len(cells) == 1:
            category = cells.text().strip()
        elif len(cells) > 2 and category and not category.endswith("權證"):
            security_id, _, name = cells.eq(0).text().partition("\u3000")
            if security_id.strip():
                result.append(
                    _Listing(
                        security_id=security_id.strip(),
                        name=name.strip(),
                        category=category,
                        listing_date=datetime.strptime(
                            cells.eq(2).text().strip(), "%Y/%m/%d"
                        ).date(),
                        market=market,
                    )
                )
    return result


def _fetch_business(security_id: str) -> str:
    """Return the 主要經營業務 that MOPS lists for a company, or "" when the request
    fails or MOPS lists none (STOCK-R11).
    """
    try:
        response = requests.post(
            ThirdPartyApi.company_business,
            data={
                "co_id": security_id,
                "queryName": "co_id",
                "inpuType": "co_id",
                "TYPEK": "all",
                "encodeURIComponent": 1,
                "firstin": True,
                "step": 1,
                "off": 1,
            },
            timeout=8,
            verify=False,  # noqa: S501
        )
        response.raise_for_status()
    except RequestException as e:
        logger.error(f"Failed to fetch the business of {security_id}: {e}")
        return ""
    business = (
        PyQuery(response.text)("tr")
        .filter(lambda _, this: PyQuery(this)("th").text() == "主要經營業務")("td")
        .text()
    )
    return re.sub(r"\s+", "", str(business))


def backfill_security_types() -> int:
    """Returns how many securities it classified."""
    unclassified_ids = set(
        Security.objects.filter(security_type__isnull=True).values_list("pk", flat=True)
    )
    id_to_security_type: dict[str, str] = {}
    for market in Market.ALL:
        for listing in _fetch_security_list(market):
            if listing.security_id in unclassified_ids and (
                security_type := SecurityType.classify(
                    listing.category, listing.security_id
                )
            ):
                id_to_security_type[listing.security_id] = security_type

    to_update = [
        Security(pk=security_id, security_type=security_type)
        for security_id, security_type in id_to_security_type.items()
    ]
    Security.objects.bulk_update(to_update, ["security_type"], batch_size=500)
    return len(to_update)


def update_market_indices_history() -> None:
    today = timezone.localdate()
    to_create_batch = []
    for market_id in (Market.TSE, Market.OTC):
        row = (
            MarketIndexPerMinute.objects.filter(market=market_id, date=today)
            .order_by("-number")
            .values("price", "date")
            .first()
        )
        if row is not None:
            to_create_batch.append(
                MarketIndexHistory(
                    market=market_id, date=row["date"], close_price=row["price"]
                )
            )
    _store_market_index_closes(to_create_batch)


def correct_market_indices_history(since: date) -> None:
    """Replace the closing indices from `since` to today with the ones TWSE and
    TPEx publish after the market closes.

    Fetches every month before writing anything, so a failed request leaves the
    stored closing indices as they were.
    """
    today = timezone.localdate()
    if since > today:
        raise ValueError(f"{since} is after today")
    corrected_closes = []
    month = since.replace(day=1)
    while month <= today:
        for market, fetch_month_closes in _MARKET_TO_INDEX_CLOSES_FETCHER.items():
            corrected_closes.extend(
                MarketIndexHistory(market=market, date=day, close_price=close)
                for day, close in fetch_month_closes(month).items()
                if since <= day <= today
            )
            sleep(_PAST_DATA_REQUEST_INTERVAL_SECONDS)
        month = (month + timedelta(days=31)).replace(day=1)
    _store_market_index_closes(corrected_closes)


def get_last_market_index_history_revision() -> int:
    return MarketIndexHistory.objects.aggregate(Max("revision"))["revision__max"] or 0


def _store_market_index_closes(closes: list[MarketIndexHistory]) -> None:
    if not closes:
        return
    with transaction.atomic():
        # Writers take revisions and commit one at a time, so a client never
        # misses a write whose revision is below the one it has synced to.
        # Reads are not blocked.
        with connection.cursor() as cursor:
            cursor.execute(
                f"LOCK TABLE {MarketIndexHistory._meta.db_table} "
                "IN SHARE ROW EXCLUSIVE MODE"
            )

        # The write time keeps revisions growing after the database is restored
        # from a backup, so a client whose revision was taken before the restore
        # still receives later writes. The next number after the largest one
        # keeps revisions growing if the clock moves back.
        revision = MarketIndexHistory.objects.aggregate(
            revision=Greatest(
                Coalesce(Max("revision"), 0) + 1,
                NowInMicroseconds(),
                output_field=BigIntegerField(),
            )
        )["revision"]
        for close in closes:
            close.revision = revision
        MarketIndexHistory.objects.bulk_create(
            closes,
            update_conflicts=True,
            update_fields=["close_price", "revision"],
            unique_fields=["market", "date"],
        )


def _fetch_tse_index_closes(month: date) -> dict[date, float]:
    response = requests.get(
        ThirdPartyApi.market_index_by_month[Market.TSE],
        params={"date": month.strftime("%Y%m%d"), "response": "json"},
        timeout=20,
    )
    response.raise_for_status()
    payload: dict = response.json()
    if "data" not in payload:
        if _TWSE_NO_DATA_MESSAGE in payload.get("stat", ""):
            return {}
        raise ValueError(f"Unexpected response: {payload}")
    fields: list[str] = payload["fields"]
    date_index = fields.index("日期")
    close_index = fields.index("收盤指數")
    return {
        roc_date_string_to_date(row[date_index].replace("/", "")): float(
            row[close_index].replace(",", "")
        )
        for row in payload["data"]
    }


def _fetch_otc_index_closes(month: date) -> dict[date, float]:
    response = requests.get(
        ThirdPartyApi.market_index_by_month[Market.OTC],
        params={"date": month.strftime("%Y/%m/%d"), "response": "json"},
        timeout=20,
    )
    response.raise_for_status()
    payload: dict = response.json()
    try:
        [table] = payload["tables"]
    except (KeyError, ValueError) as e:
        raise ValueError(f"Unexpected response: {payload}") from e
    fields: list[str] = table["fields"]
    date_index = fields.index("日期")
    close_index = fields.index("收市")
    return {
        datetime.strptime(row[date_index], "%Y/%m/%d").date(): float(
            row[close_index].replace(",", "")
        )
        for row in table["data"]
    }


_MARKET_TO_INDEX_CLOSES_FETCHER = {
    Market.TSE: _fetch_tse_index_closes,
    Market.OTC: _fetch_otc_index_closes,
}


def update_securities_history() -> None:
    today = timezone.localdate()
    to_create_batch = [
        History(
            security_id=security.pk,
            frequency=Frequency.DAILY,
            date=security.quote_date,
            quantity=security.quantity,
            close_price=security.price,
        )
        for security in Security.objects.filter(quote_date=today)
    ]
    History.objects.bulk_create(
        to_create_batch,
        update_conflicts=True,
        update_fields=["quantity", "close_price"],
        unique_fields=["security_id", "frequency", "date"],
    )
    History.objects.filter(date__lt=today - _HISTORY_RETENTION).delete()
    update_market_indices_history()


def backfill_all_securities_history() -> list[tuple[str, date]]:
    """Fill in each market's dates in the retention period that have no closes at
    all, and leave every stored close as it is.

    Returns the market and date of each request that failed, so a rerun can fill
    them in. A response in an unknown format stops the backfill, because a rerun
    cannot fix it.
    """
    today = timezone.localdate()
    market_to_ids = {
        market: set(Security.objects.filter(market=market).values_list("pk", flat=True))
        for market in Market.ALL
    }
    failures: list[tuple[str, date]] = []
    day = today - _HISTORY_RETENTION
    while day < today:
        for market in Market.ALL:
            if History.objects.filter(
                security__market=market, frequency=Frequency.DAILY, date=day
            ).exists():
                continue
            try:
                id_to_quote = _fetch_daily_quotes(market, day)
            except RequestException as e:
                logger.error(f"<{type(e).__name__}> {market} {day}: {e}")
                failures.append((market, day))
                continue
            finally:
                sleep(_PAST_DATA_REQUEST_INTERVAL_SECONDS)
            _store_daily_closes(day, id_to_quote, market_to_ids[market])
        day += timedelta(days=1)
    return failures


def backfill_securities_history(security_ids: set[str]) -> list[tuple[str, date]]:
    """Fill in each date in the retention period that a given security has no close
    for, from whichever market quotes it that date, such as a security that moved
    from the OTC market to the listed market.

    Returns what `backfill_all_securities_history` returns, and stops as it does.
    """
    today = timezone.localdate()
    since = today - _HISTORY_RETENTION
    stored = set(
        History.objects.filter(
            security_id__in=security_ids, frequency=Frequency.DAILY, date__gte=since
        ).values_list("security_id", "date")
    )
    failures: list[tuple[str, date]] = []
    day = since
    while day < today:
        missing_ids = {
            security_id
            for security_id in security_ids
            if (security_id, day) not in stored
        }
        for market in Market.ALL:
            if not missing_ids:
                break
            try:
                id_to_quote = _fetch_daily_quotes(market, day)
            except RequestException as e:
                logger.error(f"<{type(e).__name__}> {market} {day}: {e}")
                failures.append((market, day))
                continue
            finally:
                sleep(_PAST_DATA_REQUEST_INTERVAL_SECONDS)
            missing_ids -= _store_daily_closes(day, id_to_quote, missing_ids)
        day += timedelta(days=1)
    return failures


def _store_daily_closes(
    day: date, id_to_quote: dict[str, "_DailyQuote"], security_ids: set[str]
) -> set[str]:
    stored_ids = security_ids & id_to_quote.keys()
    History.objects.bulk_create(
        [
            History(
                security_id=security_id,
                frequency=Frequency.DAILY,
                date=day,
                quantity=id_to_quote[security_id].quantity,
                close_price=id_to_quote[security_id].close_price,
            )
            for security_id in stored_ids
        ],
        ignore_conflicts=True,
    )
    return stored_ids


@dataclass(frozen=True)
class _DailyQuoteSource:
    date_format: str
    query_type: str
    sid_field: str
    close_price_field: str
    quantity_field: str


class _DailyQuote(NamedTuple):
    quantity: int
    close_price: float


_MARKET_TO_DAILY_QUOTE_SOURCE = {
    Market.TSE: _DailyQuoteSource(
        date_format="%Y%m%d",
        query_type="ALLBUT0999",
        sid_field="證券代號",
        close_price_field="收盤價",
        quantity_field="成交股數",
    ),
    Market.OTC: _DailyQuoteSource(
        date_format="%Y/%m/%d",
        query_type="EW",
        sid_field="代號",
        close_price_field="收盤",
        quantity_field="成交股數",
    ),
}


def _fetch_daily_quotes(market: str, day: date) -> dict[str, _DailyQuote]:
    """Return each stock's traded quantity and close on a past date.

    A date the market was closed has no quotes. A stock that did not trade that
    date is left out.
    """
    source = _MARKET_TO_DAILY_QUOTE_SOURCE[market]
    response = requests.get(
        ThirdPartyApi.daily_quotes_by_date[market],
        params={
            "date": day.strftime(source.date_format),
            "type": source.query_type,
            "response": "json",
        },
        timeout=20,
    )
    response.raise_for_status()
    payload: dict = response.json()

    # TWSE sends no tables for a closed date; TPEx sends the tables empty.
    if "tables" not in payload:
        if _TWSE_NO_DATA_MESSAGE in payload.get("stat", ""):
            return {}
        raise ValueError(f"Unexpected response: {payload}")
    quote_tables = [
        table
        for table in payload["tables"]
        if source.sid_field in (table.get("fields") or [])
    ]
    if not quote_tables:
        raise ValueError(f"No table of daily quotes in the response: {payload}")

    sid_to_quote: dict[str, _DailyQuote] = {}
    for table in quote_tables:
        fields: list[str] = table["fields"]
        sid_index = fields.index(source.sid_field)
        close_price_index = fields.index(source.close_price_field)
        quantity_index = fields.index(source.quantity_field)
        for row in table["data"]:
            try:
                close_price = float(row[close_price_index].replace(",", ""))
            except ValueError:  # "--" or "---" when the stock did not trade
                continue
            sid_to_quote[row[sid_index].strip()] = _DailyQuote(
                quantity=int(row[quantity_index].replace(",", "")),
                close_price=close_price,
            )
    return sid_to_quote


def update_material_facts() -> None:
    logger.info("Start fetching material facts.")
    for market in Market.ALL:
        try:
            response: list[dict[str, str]] = requests.get(
                ThirdPartyApi.material_fact[market],
                verify=False,  # noqa: S501
                timeout=10,
            ).json()
            _store_material_facts(market, response)
        except Exception as e:
            logger.error(f"<{type(e).__name__}>: {e}")

    MaterialFact.objects.filter(
        date_time__lt=timezone.now() - _MATERIAL_FACT_RETENTION
    ).delete()
    logger.info("Material facts updated!")


def _store_material_facts(market: str, rows: list[dict[str, str]]) -> None:
    """A fact is identified by its security and publish time, so of two facts with
    the same ones, the one later in `rows` is kept.
    """
    id_key = "公司代號" if market == Market.TSE else "SecuritiesCompanyCode"
    # The TWSE key really ends with a space; the TPEx key does not.
    title_key = "主旨 " if market == Market.TSE else "主旨"
    known_ids = set(
        Security.objects.filter(
            pk__in={row.get(id_key) for row in rows} - {None}
        ).values_list("pk", flat=True)
    )
    key_to_fact: dict[tuple[str, datetime], MaterialFact] = {}
    for row in rows:
        if (security_id := row.get(id_key)) is None:
            logger.error(f"Skipped a material fact without {id_key}: {row}")
            continue
        if security_id not in known_ids:
            logger.info(f"Skipped a material fact of {security_id}: not a security.")
            continue
        try:
            fact = MaterialFact(
                security_id=security_id,
                date_time=datetime.combine(
                    roc_date_string_to_date(row["發言日期"]),
                    time(
                        int(row["發言時間"][-6:-4] or 0),
                        int(row["發言時間"][-4:-2] or 0),
                        int(row["發言時間"][-2:] or 0),
                    ),
                    tzinfo=_TAIWAN_TIMEZONE,
                ),
                title=row[title_key],
                description=row["說明"],
            )
        except (KeyError, ValueError) as e:
            logger.error(f"Skipped a material fact <{type(e).__name__}>: {e} {row}")
            continue
        key = (security_id, fact.date_time)
        if key in key_to_fact:
            logger.warning(
                f"Two material facts of {security_id} at {fact.date_time}; "
                "kept the later one in the data."
            )
        key_to_fact[key] = fact

    MaterialFact.objects.bulk_create(
        key_to_fact.values(),
        update_conflicts=True,
        update_fields=["title", "description"],
        unique_fields=["security_id", "date_time"],
    )


def roc_date_string_to_date(roc_date_string: str) -> date:
    return datetime(
        int(roc_date_string[:3]) + 1911,
        int(roc_date_string[3:5]),
        int(roc_date_string[5:]),
    ).date()

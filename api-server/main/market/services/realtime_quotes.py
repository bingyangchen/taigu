import logging
import math
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta
from itertools import count
from threading import BoundedSemaphore, Condition, Lock
from time import monotonic, sleep

import requests
import urllib3
from django.db import connections, transaction
from django.utils import timezone
from requests import ConnectTimeout, ReadTimeout

from main.market import Market, ThirdPartyApi
from main.market.cache import IntradayPricesCacheManager
from main.market.models import MarketIndexPerMinute, Security, StockPricePerMinute

logger = logging.getLogger(__name__)
# The realtime requests skip certificate verification (see
# RealtimeQuoteFetcher.request), which would log a warning for each of them.
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

_INDEX_ID_TO_MARKET_ID = {"t00": Market.TSE, "o00": Market.OTC}
_MARKET_CLOSE_MINUTE = 270  # 13:30, counted in minutes after the 09:00 open

# Seen in dev from TWSE's realtime API: a request for 145, 150, or 160 symbols gets
# data for each; one for 180 to 270 symbols gets HTTP 200 with rtcode 9999 and no
# data; one for 285 symbols, a 4,114-character URL, gets HTTP 414. A batch also
# carries the two indexes, 147 symbols in all. A larger batch would save at most one
# request per round. Full discussion in
# docs/plans/archive/0027-realtime-quotes-every-30-seconds.md.
_REALTIME_STOCKS_PER_BATCH = 145
# The realtime API allows 3 requests in 5 seconds. Seen in dev at the opening: with
# requests 1.7 seconds apart, TWSE often returned an empty body or cut the
# connection; whether the interval caused it is not known, so requests keep a
# margin below the limit. A round of the 2,430 stocks in dev, 17 requests, takes
# about 34 seconds, almost all of it spent waiting between requests, so the next
# round starts right after it (MKT-R1).
_REALTIME_REQUEST_INTERVAL_SECONDS = 2.0
# (connect, read) in seconds. A slow response never overwrites newer quotes
# (MKT-R1), so these no longer need to end a round within a minute; a longer wait
# holds a thread and a connection for each request waiting on a reply, and these
# keep them to about 61. Full discussion in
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


class _RealtimeWriteState:
    """When the fetch that last wrote each record was sent, so that a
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
    def __init__(self) -> None:
        securities = Security.objects.filter(
            market__isnull=False, is_delisted=False
        ).values("pk", "market")
        index_symbols = [
            f"{market_id}_{index_id}.tw"
            for index_id, market_id in _INDEX_ID_TO_MARKET_ID.items()
        ]
        stock_symbols = [f"{x['market']}_{x['pk']}.tw" for x in securities]
        # Every batch carries the indexes (MKT-R1), and with no stocks one batch
        # still does.
        self.batches = [
            index_symbols + stock_symbols[i : i + _REALTIME_STOCKS_PER_BATCH]
            for i in range(0, max(len(stock_symbols), 1), _REALTIME_STOCKS_PER_BATCH)
        ]
        self._states = [_RealtimeWriteState() for _ in self.batches]
        # Every batch writes the same index points, so their write times are shared.
        self._index_state = _RealtimeWriteState()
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
        self, rows: list[dict], sent_at: datetime, state: _RealtimeWriteState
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
                    if index_value is None or minutes_after_opening is None:
                        continue
                    index_point = ("index_point", market_id, minutes_after_opening)
                    index_state = self._index_state
                    with index_state.lock:
                        if not index_state.is_newer(index_point, sent_at):
                            continue
                        _store_market_index_per_minute(
                            market_id=market_id,
                            date_=date_,
                            minutes_after_opening=minutes_after_opening,
                            price=index_value,
                            fluct_price=round(index_value - yesterday_price, 2),
                        )
                        index_state.mark_written([index_point], sent_at)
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
    def __init__(self, limit: int) -> None:
        self._condition = Condition()
        self._limit = limit
        self._in_flight = 0

    def take(self) -> int:
        with self._condition:
            self._condition.wait_for(lambda: self._in_flight < self._limit)
            self._in_flight += 1
            return self._in_flight

    def give_back(self) -> None:
        with self._condition:
            self._in_flight -= 1
            self._condition.notify()


class _RealtimeRound:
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

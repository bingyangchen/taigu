import logging
import math
import re
from collections import defaultdict
from collections.abc import Collection
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from datetime import timezone as stdlib_timezone
from threading import BoundedSemaphore, Condition
from time import monotonic, sleep
from typing import NamedTuple

import requests
import urllib3
from django.db import close_old_connections, connection, connections, transaction
from django.db.models import BigIntegerField, Max
from django.db.models.functions import Coalesce, Greatest
from django.utils import timezone
from pyquery import PyQuery
from requests import ConnectTimeout, JSONDecodeError, ReadTimeout, RequestException

from main.core.data_change import append_data_change_log
from main.core.models import DataChangeLog
from main.market import Frequency, Market, SecurityType, ThirdPartyApi
from main.market.cache import TimeSeriesStockInfoCacheManager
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


class OutBoundRequestRateLimiter:
    def __init__(self, interval: float = 1.7) -> None:
        self.interval = interval
        self.condition = Condition()
        self.next_batch_index = 0
        self.next_request_at = monotonic()

    def wait(self, batch_index: int) -> None:
        with self.condition:
            self.condition.wait_for(lambda: batch_index == self.next_batch_index)
            wait_time = self.next_request_at - monotonic()
            if wait_time > 0:
                sleep(wait_time)
            self.next_request_at = monotonic() + self.interval
            self.next_batch_index += 1
            self.condition.notify_all()


def fetch_and_store_realtime_stock_info() -> None:
    batch_size = 145
    wait_interval = 1.7  # There's a 3 requests per 5 seconds API rate limit.
    db_connection_count = 4
    logger.info("Start fetching realtime sotck info. Batch size: %d", batch_size)

    # The realtime API answers a code only under its own market's prefix.
    query_set = Security.objects.filter(market__isnull=False, is_delisted=False).values(
        "pk", "market"
    )
    symbols = [
        f"{market_id}_{index_id}.tw"
        for index_id, market_id in _INDEX_ID_TO_MARKET_ID.items()
    ] + [f"{x['market']}_{x['pk']}.tw" for x in query_set]
    batches = [symbols[i : i + batch_size] for i in range(0, len(symbols), batch_size)]
    batch_count = len(batches)
    logger.info(f"# of threads: {batch_count}")

    rate_limiter = OutBoundRequestRateLimiter(interval=wait_interval)
    db_semaphore = BoundedSemaphore(db_connection_count)
    futures = {}
    with ThreadPoolExecutor(max_workers=batch_count) as executor:
        for batch_index, batch in enumerate(batches):
            future = executor.submit(
                _fetch_and_store_realtime_stock_batch,
                batch,
                batch_index,
                rate_limiter,
                db_semaphore,
            )
            futures[future] = batch_index + 1

        failed_batches = 0
        for future in as_completed(futures):
            batch_number = futures[future]
            try:
                future.result()
            except ConnectTimeout:
                failed_batches += 1
                logger.warning("ConnectTimeout: batch %s", batch_number)
            except ReadTimeout:
                failed_batches += 1
                logger.warning("ReadTimeout: batch %s", batch_number)
            except JSONDecodeError:
                failed_batches += 1
                logger.warning("JSONDecodeError: batch %s", batch_number)
            except Exception:
                failed_batches += 1
                logger.exception("Failed to process batch %s", batch_number)

    if failed_batches:
        logger.warning(
            "Realtime stock info update completed with %s failed batches.",
            failed_batches,
        )
    else:
        logger.info("All realtime stock info updated!")


def _fetch_and_store_realtime_stock_batch(
    batch: list[str],
    batch_index: int,
    rate_limiter: OutBoundRequestRateLimiter,
    db_semaphore: BoundedSemaphore,
) -> None:
    url = f"{ThirdPartyApi.realtime['stock']}{'|'.join(batch)}"
    rate_limiter.wait(batch_index)
    response = requests.get(url, timeout=(6, 24), verify=False)  # noqa: S501
    response.raise_for_status()
    json_data = response.json()
    received_at = timezone.localtime()
    with db_semaphore:
        close_old_connections()
        try:
            to_update_batch = []
            to_store_stock_price_batch = []
            minutes_after_opening = _get_minutes_after_opening(received_at)
            intraday_slot_number = _get_intraday_five_minute_slot(received_at)
            today = timezone.localdate(received_at)
            for row in json_data["msgArray"]:
                try:
                    security_id = row["c"]
                    if not security_id:
                        continue

                    date_ = datetime.strptime(row["d"], "%Y%m%d").date()
                    if date_ != today:
                        continue

                    yesterday_price = _parse_quote_price(row.get("y")) or 0.0
                    if (
                        market_id := _INDEX_ID_TO_MARKET_ID.get(security_id)
                    ) is not None:
                        # An index takes only the value TWSE reports (MKT-R5). The
                        # stock fallback of MKT-R2 would end at yesterday's close,
                        # because an index quote has only "z" and "y" (seen in the
                        # TWSE realtime API), and overwrite the closing point.
                        index_value = _parse_quote_price(row.get("z"))
                        if (
                            index_value is not None
                            and minutes_after_opening is not None
                        ):
                            _store_market_index_per_minute(
                                market_id=market_id,
                                date_=date_,
                                minutes_after_opening=minutes_after_opening,
                                price=index_value,
                                fluct_price=round(index_value - yesterday_price, 2),
                            )
                        continue

                    price = _determine_stock_price(row)
                    if price is None:
                        continue

                    fluct_price = round(price - yesterday_price, 2)
                    lots = row.get("v")
                    to_update_batch.append(
                        Security(
                            pk=security_id,
                            quote_date=date_,
                            quantity=int(lots) * 1000 if lots not in (None, "-") else 0,
                            close_price=price,
                            fluct_price=fluct_price,
                        )
                    )
                    if intraday_slot_number is not None:
                        to_store_stock_price_batch.append(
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
                to_update_batch,
                ["quote_date", "quantity", "close_price", "fluct_price"],
            )
            _bulk_store_stock_price_per_minute(to_store_stock_price_batch)
        finally:
            connections.close_all()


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


def _determine_stock_price(row: dict) -> float | None:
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


def _get_minutes_after_opening(now: datetime) -> int | None:
    minutes_after_opening = (now.hour - 9) * 60 + now.minute
    if minutes_after_opening < 0:
        return None

    # Every fetch after 13:30 updates the 13:30 point (MKT-R5, MKT-R6).
    return min(minutes_after_opening, _MARKET_CLOSE_MINUTE)


def _get_intraday_five_minute_slot(now: datetime) -> int | None:
    minutes_after_opening = _get_minutes_after_opening(now)
    if minutes_after_opening is None:
        return None
    return math.ceil(minutes_after_opening / 5) * 5


def _bulk_store_stock_price_per_minute(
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
    TimeSeriesStockInfoCacheManager.delete_many(security_ids)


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
    TimeSeriesStockInfoCacheManager.delete(market_id)


class _Listing(NamedTuple):
    """A security as the listed or the OTC list shows it."""

    security_id: str
    name: str
    category: str  # 有價證券別
    listing_date: date
    market: str


def update_securities() -> None:
    """Update the security table from the listed and OTC lists (MKT-R10, MKT-R25).

    Raises without changing the table when a list cannot be fetched or lists no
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
        if due_listing is None or due_listing.category.endswith("權證"):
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
    """The listing whose market the security trades in from tomorrow on: the latest
    one listed by tomorrow.
    """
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
    """Return each security on the listed or the OTC list.

    The list groups securities by 有價證券別, and a row with a single cell names the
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
        elif len(cells) > 2 and category:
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
            data={  # The form fields of https://mopsov.twse.com.tw/mops/web/t05st03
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
    """Returns how many stocks it classified."""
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


def update_all_stocks_history() -> None:
    today = timezone.localdate()
    to_create_batch = [
        History(
            security_id=security.pk,
            frequency=Frequency.DAILY,
            date=security.quote_date,
            quantity=security.quantity,
            close_price=security.close_price,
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


def backfill_all_stocks_history(
    security_ids: Collection[str] = (),
) -> list[tuple[str, date]]:
    """Fill in the daily closes missing from the retention period.

    Leaves every stored close as it is. Without `security_ids`, skips a market's
    dates that already have closes. With `security_ids`, fills in each date that a
    given security has no close for, from whichever market quotes it that date,
    such as a security that moved from the OTC market to the listed market.

    Returns the market and date of each request that failed, so a rerun can fill
    them in. A response in an unknown format stops the backfill, because a rerun
    cannot fix it.
    """
    if security_ids:
        return _backfill_securities_history(set(security_ids))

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


def _backfill_securities_history(security_ids: set[str]) -> list[tuple[str, date]]:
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
    """Store the closes of `security_ids` that `id_to_quote` has, and return the
    IDs it stored.
    """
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
    """Store the material facts of the securities in the security table (STOCK-R12).

    A fact is identified by its security and publish time, so of two facts with the
    same ones, the one later in `rows` is kept.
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

import logging
import math
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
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

from main.market import Frequency, SecurityType, ThirdPartyApi, TradeType
from main.market.cache import TimeSeriesStockInfoCacheManager
from main.market.models import (
    Company,
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    MaterialFact,
    NowInMicroseconds,
    StockInfo,
    StockPricePerMinute,
)

logger = logging.getLogger(__name__)
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

_INDEX_ID_TO_MARKET_ID = {"t00": TradeType.TSE, "o00": TradeType.OTC}
_HISTORY_RETENTION = timedelta(days=365)
_MARKET_CLOSE_MINUTE = 270  # 13:30, counted in minutes after the 09:00 open

_TWSE_NO_DATA_MESSAGE = "沒有符合條件的資料"

# TWSE blocks clients that send requests too fast. Its realtime API allows 3
# requests in 5 seconds; the commands that fetch past data stay below that.
_PAST_DATA_REQUEST_INTERVAL_SECONDS = 2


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

    query_set = Company.objects.filter(trade_type__isnull=False).values(
        "pk", "trade_type"
    )
    symbols = [
        f"{market_id}_{index_id}.tw"
        for index_id, market_id in _INDEX_ID_TO_MARKET_ID.items()
    ] + [f"{x['trade_type']}_{x['pk']}.tw" for x in query_set]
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
                    company_id = row["c"]
                    if not company_id:
                        continue

                    # A quote dated before today means the market has not opened
                    # today (MKT-R4).
                    date_ = datetime.strptime(row["d"], "%Y%m%d").date()
                    if date_ != today:
                        continue

                    yesterday_price = _parse_quote_price(row.get("y")) or 0.0
                    if (
                        market_id := _INDEX_ID_TO_MARKET_ID.get(company_id)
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
                        StockInfo(
                            company_id=company_id,
                            date=date_,
                            quantity=int(lots) * 1000 if lots not in (None, "-") else 0,
                            close_price=price,
                            fluct_price=fluct_price,
                        )
                    )
                    if intraday_slot_number is not None:
                        to_store_stock_price_batch.append(
                            StockPricePerMinute(
                                company_id=company_id,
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

            StockInfo.objects.bulk_create(
                to_update_batch,
                update_conflicts=True,
                update_fields=["date", "quantity", "close_price", "fluct_price"],
                unique_fields=["company_id"],
            )
            _bulk_store_stock_price_per_minute(to_store_stock_price_batch)
        finally:
            connections.close_all()


def _parse_quote_price(value: str | None) -> float | None:
    """Return a price of a TWSE realtime quote, which sends "-" or 0 for none."""
    if value in (None, "-") or (price := round(float(value), 2)) <= 0:
        return None
    return price


def _parse_quote_prices(value: str | None) -> list[float]:
    """Return the positive prices of a TWSE bid or ask list, such as "101.5_102.0_"."""
    if value in (None, "-"):
        return []
    return [
        round(float(price), 2)
        for price in filter(None, value.split("_"))
        if float(price) > 0
    ]


def _determine_stock_price(row: dict) -> float | None:
    """Return a stock's current price by the fallback order of MKT-R2."""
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

    company_ids = list({record.company_id for record in to_store_batch})
    trading_date = to_store_batch[0].date
    with transaction.atomic():
        StockPricePerMinute.objects.filter(company_id__in=company_ids).exclude(
            date=trading_date
        ).delete()
        StockPricePerMinute.objects.bulk_create(
            to_store_batch,
            update_conflicts=True,
            update_fields=["price", "fluct_price"],
            unique_fields=["company_id", "date", "number"],
        )
    TimeSeriesStockInfoCacheManager.delete_many(company_ids)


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


def update_company_list() -> None:
    logger.info("Start updating company list.")

    today = date.today()
    new_sids = []
    to_create_stock_info = []
    for trade_type in (TradeType.TSE, TradeType.OTC):
        try:
            response: list[dict[str, str]] = requests.get(
                ThirdPartyApi.single_day[trade_type],
                verify=False,  # noqa: S501
                timeout=10,
            ).json()
            incoming_sids = {
                (row.get("SecuritiesCompanyCode") or row.get("Code"))
                for row in response
            }
            existing_sids = {
                c.pk for c in Company.objects.filter(trade_type=trade_type)
            }
            for sid in incoming_sids - existing_sids:
                try:
                    _c, created = Company.objects.get_or_create(pk=sid)
                    if created:
                        to_create_stock_info.append(
                            StockInfo(
                                company_id=sid,
                                date=today,
                                quantity=0,
                                close_price=0,
                                fluct_price=0,
                            )
                        )
                        new_sids.append(sid)
                except Exception as e:
                    logger.error(f"<{type(e).__name__}>: {e}")
                finally:
                    sleep(1.5)
        except Exception as e:
            logger.error(f"<{type(e).__name__}>: {e}")

    StockInfo.objects.bulk_create(
        to_create_stock_info,
        ignore_conflicts=True,
        update_fields=["date", "quantity", "close_price", "fluct_price"],
        unique_fields=["company_id"],
    )

    logger.info(f"New company list: {new_sids}")
    logger.info("Company list updated!")


def backfill_security_types() -> int:
    """Returns how many stocks it classified."""
    unclassified_sids = set(
        Company.objects.filter(security_type__isnull=True).values_list("pk", flat=True)
    )
    sid_to_security_type: dict[str, str] = {}
    for trade_type in (TradeType.TSE, TradeType.OTC):
        response = requests.get(
            ThirdPartyApi.security_list[trade_type],
            timeout=60,
            verify=False,  # noqa: S501
        )
        response.raise_for_status()
        for sid, category in _parse_security_list(response.content.decode("ms950")):
            if sid in unclassified_sids and (
                security_type := SecurityType.classify(category, sid)
            ):
                sid_to_security_type[sid] = security_type

    to_update = [
        Company(pk=sid, security_type=security_type)
        for sid, security_type in sid_to_security_type.items()
    ]
    Company.objects.bulk_update(to_update, ["security_type"], batch_size=500)
    return len(to_update)


def _parse_security_list(html: str) -> list[tuple[str, str]]:
    """Returns a (stock ID, 有價證券別) pair for each security on the list.

    The list groups securities by 有價證券別, and a row with a single cell names the
    group below it. A security's first cell holds its code and its name, separated
    by a full-width space.
    """
    result = []
    category = ""
    for row in PyQuery(html)("tr").items():
        cells = row("td")
        if len(cells) == 1:
            category = cells.text().strip()
        elif len(cells) > 1 and category:
            sid = cells.eq(0).text().split("\u3000")[0].strip()
            if sid:
                result.append((sid, category))
    return result


def update_market_indices_history() -> None:
    today = timezone.localdate()
    to_create_batch = []
    for market_id in (TradeType.TSE, TradeType.OTC):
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
    """Write the closes under one new revision, replacing a stored close of the
    same market and date.
    """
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
    """Return the TAIEX close of each trading day in the month of `month`."""
    response = requests.get(
        ThirdPartyApi.market_index_by_month[TradeType.TSE],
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
    """Return the TPEx index close of each trading day in the month of `month`."""
    response = requests.get(
        ThirdPartyApi.market_index_by_month[TradeType.OTC],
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
    TradeType.TSE: _fetch_tse_index_closes,
    TradeType.OTC: _fetch_otc_index_closes,
}


def update_all_stocks_history() -> None:
    today = timezone.localdate()
    to_create_batch = [
        History(
            company_id=stock_info.company.pk,
            frequency=Frequency.DAILY,
            date=stock_info.date,
            quantity=stock_info.quantity,
            close_price=stock_info.close_price,
        )
        for stock_info in StockInfo.objects.filter(date=today).select_related("company")
    ]
    History.objects.bulk_create(
        to_create_batch,
        update_conflicts=True,
        update_fields=["quantity", "close_price"],
        unique_fields=["company_id", "frequency", "date"],
    )
    History.objects.filter(date__lt=today - _HISTORY_RETENTION).delete()
    update_market_indices_history()


def backfill_all_stocks_history() -> list[tuple[str, date]]:
    """Fill in the daily closes missing from the retention period.

    Leaves every stored close as it is, and skips a market's dates that already
    have closes. Returns the market and date of each request that failed, so a
    rerun can fill them in. A response in an unknown format stops the backfill,
    because a rerun cannot fix it.
    """
    today = timezone.localdate()
    market_to_sids = {
        market: set(
            Company.objects.filter(trade_type=market).values_list("pk", flat=True)
        )
        for market in TradeType.ALL
    }
    failures: list[tuple[str, date]] = []
    day = today - _HISTORY_RETENTION
    while day < today:
        for market in TradeType.ALL:
            if History.objects.filter(
                company__trade_type=market, frequency=Frequency.DAILY, date=day
            ).exists():
                continue
            try:
                sid_to_quote = _fetch_daily_quotes(market, day)
            except RequestException as e:
                logger.error(f"<{type(e).__name__}> {market} {day}: {e}")
                failures.append((market, day))
                continue
            finally:
                sleep(_PAST_DATA_REQUEST_INTERVAL_SECONDS)
            History.objects.bulk_create(
                [
                    History(
                        company_id=sid,
                        frequency=Frequency.DAILY,
                        date=day,
                        quantity=quote.quantity,
                        close_price=quote.close_price,
                    )
                    for sid, quote in sid_to_quote.items()
                    if sid in market_to_sids[market]
                ],
                ignore_conflicts=True,
            )
        day += timedelta(days=1)
    return failures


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
    TradeType.TSE: _DailyQuoteSource(
        date_format="%Y%m%d",
        query_type="ALLBUT0999",
        sid_field="證券代號",
        close_price_field="收盤價",
        quantity_field="成交股數",
    ),
    TradeType.OTC: _DailyQuoteSource(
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
    for trade_type in [TradeType.TSE, TradeType.OTC]:
        try:
            response: list[dict[str, str]] = requests.get(
                ThirdPartyApi.material_fact[trade_type],
                verify=False,  # noqa: S501
                timeout=10,
            ).json()

            stock_id_key = (
                "公司代號" if trade_type == TradeType.TSE else "SecuritiesCompanyCode"
            )
            stock_id_set = {row[stock_id_key] for row in response}
            for stock_id in stock_id_set - {
                row["pk"]
                for row in Company.objects.filter(pk__in=stock_id_set).values("pk")
            }:
                # Not bulk_create: only CompanyManager.get_or_create fetches the
                # company's name and trade type.
                Company.objects.get_or_create(pk=stock_id)
                sleep(0.5)

            MaterialFact.objects.bulk_create(
                [
                    MaterialFact(
                        company_id=row[stock_id_key],
                        date_time=datetime.combine(
                            roc_date_string_to_date(row["發言日期"]),
                            time(
                                int(row["發言時間"][-6:-4] or 0),
                                int(row["發言時間"][-4:-2] or 0),
                                int(row["發言時間"][-2:] or 0),
                            ),
                            tzinfo=stdlib_timezone(timedelta(hours=8)),
                        ),
                        # The TWSE key really ends with a space; the TPEx key does not.
                        title=row["主旨 " if trade_type == TradeType.TSE else "主旨"],
                        description=row["說明"],
                    )
                    for row in response
                ],
                update_conflicts=True,
                update_fields=["title", "description"],
                unique_fields=["company_id", "date_time"],
            )
        except Exception as e:
            logger.error(f"<{type(e).__name__}>: {e}")

    MaterialFact.objects.filter(
        date_time__lt=(datetime.now(UTC) + timedelta(hours=8)) - timedelta(days=30)
    ).delete()
    logger.info("Material facts updated!")


def roc_date_string_to_date(roc_date_string: str) -> date:
    return datetime(
        int(roc_date_string[:3]) + 1911,
        int(roc_date_string[3:5]),
        int(roc_date_string[5:]),
    ).date()

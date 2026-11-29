import logging
import math
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from datetime import timezone as stdlib_timezone
from threading import BoundedSemaphore, Condition
from time import monotonic, sleep
from typing import Literal, NamedTuple

import requests
import urllib3
from django.db import close_old_connections, connections, transaction
from django.utils import timezone
from pyquery import PyQuery
from requests import ConnectTimeout, JSONDecodeError, ReadTimeout, RequestException

from main.market import Frequency, SecurityType, ThirdPartyApi, TradeType
from main.market.cache import (
    TimeSeriesStockInfo,
    TimeSeriesStockInfoCacheManager,
    TimeSeriesStockInfoPointData,
)
from main.market.models import (
    Company,
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    MaterialFact,
    StockInfo,
    StockPricePerMinute,
)

logger = logging.getLogger(__name__)
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

MARKET_INDICES = ("t00", "o00")
_HISTORY_RETENTION = timedelta(days=365)

_TWSE_NO_DATA_MESSAGE = "沒有符合條件的資料"

# TWSE blocks clients that send requests too fast. Its realtime API allows 3
# requests in 5 seconds; the backfill stays below that.
_BACKFILL_REQUEST_INTERVAL_SECONDS = 2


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
    symbols = [f"tse_{MARKET_INDICES[0]}.tw", f"otc_{MARKET_INDICES[1]}.tw"] + [
        f"{x['trade_type']}_{x['pk']}.tw" for x in query_set
    ]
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
            intraday_slot_number = _get_intraday_five_minute_slot(received_at)
            today = timezone.localdate(received_at)
            for row in json_data["msgArray"]:
                try:
                    company_id = row["c"]
                    if not company_id:
                        continue

                    date_ = datetime.strptime(row["d"], "%Y%m%d").date()
                    quantity = (
                        int(v) * 1000 if (v := row.get("v")) not in (None, "-") else 0
                    )
                    yesterday_price = (
                        round(float(y), 2)
                        if (y := row.get("y")) not in (None, "-")
                        else 0.0
                    )
                    current_dealt_price = (
                        round(float(z), 2)
                        if (z := row.get("z")) not in (None, "-")
                        else None
                    )
                    ask_prices = (
                        [
                            round(float(ask_price), 2)
                            for ask_price in filter(None, a.split("_"))
                            if float(ask_price) > 0
                        ]
                        if (a := row.get("a")) not in (None, "-")
                        else []
                    )
                    lowest_ask_price = min(ask_prices) if ask_prices else None
                    bid_prices = (
                        [
                            round(float(bid_price), 2)
                            for bid_price in filter(None, b.split("_"))
                            if float(bid_price) > 0
                        ]
                        if (b := row.get("b")) not in (None, "-")
                        else []
                    )
                    highest_bid_price = max(bid_prices) if bid_prices else None
                    price_upper_bound = (
                        round(float(u), 2)
                        if (u := row.get("u")) not in (None, "-")
                        else None
                    )
                    price_lower_bound = (
                        round(float(w), 2)
                        if (w := row.get("w")) not in (None, "-")
                        else None
                    )

                    # The fallback order is MKT-R2 in docs/specs/market-data.md.
                    price = 0.0
                    if current_dealt_price:
                        price = current_dealt_price
                    elif lowest_ask_price is not None and highest_bid_price is not None:
                        price = round((lowest_ask_price + highest_bid_price) / 2, 2)
                    elif (
                        highest_bid_price is not None and price_upper_bound is not None
                    ):
                        price = price_upper_bound
                    elif lowest_ask_price is not None and price_lower_bound is not None:
                        price = price_lower_bound
                    elif yesterday_price:
                        price = yesterday_price

                    # Skip a stock with no price, and a quote dated before today, which
                    # means the market has not opened today.
                    if today == date_ and price:
                        fluct_price = round(price - yesterday_price, 2)
                        if company_id in MARKET_INDICES:
                            _store_market_index_per_minute(
                                id=company_id,
                                date_=date_,
                                price=price,
                                fluct_price=fluct_price,
                            )
                        else:
                            to_update_batch.append(
                                StockInfo(
                                    company_id=company_id,
                                    date=date_,
                                    quantity=quantity,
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


def _get_minutes_after_opening(now: datetime) -> int | None:
    minutes_after_opening = (now.hour - 9) * 60 + now.minute
    if minutes_after_opening < 0 or (270 < minutes_after_opening < 298):
        return None
    return min(minutes_after_opening, 270)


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
    id: Literal["t00", "o00"], date_: date, price: float, fluct_price: float
) -> None:
    minutes_after_opening = _get_minutes_after_opening(timezone.localtime())
    if minutes_after_opening is None:
        return

    market_id = TradeType.TSE if id == "t00" else TradeType.OTC

    delete_count, _ = (
        MarketIndexPerMinute.objects.filter(market=market_id)
        .exclude(date=date_)
        .delete()
    )
    if delete_count:
        TimeSeriesStockInfoCacheManager.delete(market_id)
    elif (
        previous_cache_data := TimeSeriesStockInfoCacheManager.get(market_id)
    ) is not None:
        current_data_to_cache = {
            minutes_after_opening: TimeSeriesStockInfoPointData(
                date=date_, price=price, fluct_price=fluct_price
            )
        }
        current_data_to_cache.update(previous_cache_data.model_dump()["data"])
        TimeSeriesStockInfoCacheManager.set(
            market_id, TimeSeriesStockInfo(data=current_data_to_cache), 300
        )

    MarketIndexPerMinute.objects.get_or_create(
        market=market_id,
        date=date_,
        number=minutes_after_opening,
        defaults={"price": price, "fluct_price": fluct_price},
    )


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


def backfill_security_types() -> None:
    """
    Writes the security type of every stock that has none yet, from TWSE's lists of
    listed and OTC securities. A stock missing from both lists, such as a delisted
    one, stays unclassified.
    """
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
        for sid, category in _parse_security_list(
            response.content.decode("ms950", errors="replace")
        ):
            if sid in unclassified_sids and (
                security_type := SecurityType.classify(category, sid)
            ):
                sid_to_security_type[sid] = security_type

    to_update = [
        Company(pk=sid, security_type=security_type)
        for sid, security_type in sid_to_security_type.items()
    ]
    Company.objects.bulk_update(to_update, ["security_type"], batch_size=500)
    logger.info(f"Wrote the security types of {len(to_update)} stocks.")


def _parse_security_list(html: str) -> list[tuple[str, str]]:
    """
    Returns (stock ID, 有價證券別) for each row of a TWSE security list, where a row
    with a single cell starts the section of that 有價證券別.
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
    MarketIndexHistory.objects.bulk_create(
        to_create_batch,
        update_conflicts=True,
        update_fields=["close_price"],
        unique_fields=["market", "date"],
    )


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
                sleep(_BACKFILL_REQUEST_INTERVAL_SECONDS)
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

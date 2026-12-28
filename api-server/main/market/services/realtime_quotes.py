import heapq
import logging
import math
import ssl
from collections import defaultdict
from collections.abc import Callable, Collection, Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta
from http import HTTPStatus
from threading import Condition, Lock
from time import monotonic, sleep
from typing import NamedTuple

import urllib3
from django.db import connections, transaction
from django.utils import timezone
from redis import RedisError

from main.market import Market, ThirdPartyApi
from main.market.cache import IntradayPricesCacheManager
from main.market.models import MarketIndexPerMinute, Security, StockPricePerMinute
from main.market.services.viewed_stocks import get_viewed_stock_ids

logger = logging.getLogger(__name__)

_INDEX_ID_TO_MARKET_ID = {"t00": Market.TSE, "o00": Market.OTC}
_INDEX_SYMBOLS = [
    f"{market_id}_{index_id}.tw"
    for index_id, market_id in _INDEX_ID_TO_MARKET_ID.items()
]
_INTRADAY_SLOT_MINUTES = 5
_MARKET_CLOSE_MINUTE = 270  # 13:30, counted in minutes after the 09:00 open

# Seen from TWSE's realtime API in trading hours: the more symbols a request has, the
# more often it fails (an empty body, a cut connection, or no reply in time) and the
# later the reply comes. Requests for 25, 50, 75, and 147 symbols succeeded 89%, 76%,
# 49%, and 11% of the time. With 25 stocks a request, many stocks would go more than 5
# minutes without a fetch and miss an intraday point (MKT-R6). Full discussion in
# docs/plans/archive/0031-viewed-stocks-first.md.
_REALTIME_STOCKS_PER_REQUEST = 50
# The realtime API allows 3 requests in 5 seconds. Seen at the opening: with
# requests 1.7 seconds apart, TWSE often returned an empty body or cut the
# connection; whether the interval caused it is not known, so requests keep a
# margin below the limit.
_REALTIME_REQUEST_INTERVAL_SECONDS = 2.0
# A slow response is still worth waiting for, since it never overwrites newer quotes
# (MKT-R1), but each request waiting on a reply holds a thread and a connection, and
# these keep them to about 61. Full discussion in
# docs/plans/archive/0027-realtime-quotes-every-30-seconds.md.
_REALTIME_CONNECT_TIMEOUT_SECONDS = 30
_REALTIME_READ_TIMEOUT_SECONDS = 90
# Enough threads that a request seldom waits for one: a request that does is sent
# late, and the next one an interval after it, so the rate limit still holds.
_REALTIME_MAX_REQUESTS_IN_FLIGHT = (
    math.ceil(
        (_REALTIME_CONNECT_TIMEOUT_SECONDS + _REALTIME_READ_TIMEOUT_SECONDS)
        / _REALTIME_REQUEST_INTERVAL_SECONDS
    )
    + 1
)
_REALTIME_FETCH_END = time(14, 0)
_TWSE_REALTIME_OK = "0000"

_RECENTLY_SENT = timedelta(seconds=30)
_VIEWED_STOCKS_RETRY_SECONDS = 60
_SUMMARY_INTERVAL_SECONDS = 60
# What the summary counts as fresh follows the Standard plan's update interval, and what
# it counts as stale, the interval of the intraday points (MKT-R6).
_FRESH_FOR = timedelta(seconds=30)
_STALE_AFTER = timedelta(minutes=_INTRADAY_SLOT_MINUTES)

type _Record = Security | StockPricePerMinute | MarketIndexPerMinute


class RealtimeResponseError(Exception):
    pass


class RealtimeQuoteFetcher:
    def __init__(self) -> None:
        self.stock_id_to_symbol = {
            stock_id: f"{market_id}_{stock_id}.tw"
            for stock_id, market_id in Security.objects.filter(
                market__isnull=False, is_delisted=False
            ).values_list("pk", "market")
        }
        self.newest_index_quoted_at: datetime | None = None
        self._write_state = _RealtimeWriteState()
        # Not requests, which loads the CA certificates again for every connection even
        # when its adapter is given an SSL context. Full discussion in
        # docs/plans/archive/0031-viewed-stocks-first.md.
        self._http = urllib3.PoolManager(
            maxsize=_REALTIME_MAX_REQUESTS_IN_FLIGHT,
            # By default urllib3 resends a failed request at once, which would exceed
            # TWSE's rate limit and put the failed stocks before the others (MKT-R26).
            retries=False,
            timeout=urllib3.Timeout(
                connect=_REALTIME_CONNECT_TIMEOUT_SECONDS,
                read=_REALTIME_READ_TIMEOUT_SECONDS,
            ),
            headers=urllib3.make_headers(accept_encoding=True),
            ssl_context=_make_ssl_context(),
        )

    def request(self, stock_ids: Iterable[str]) -> urllib3.BaseHTTPResponse:
        symbols = [
            *_INDEX_SYMBOLS,
            *(self.stock_id_to_symbol[stock_id] for stock_id in stock_ids),
        ]
        return self._http.request(
            "GET",
            f"{ThirdPartyApi.realtime['stock']}{'|'.join(symbols)}",
            # Following a redirect would send another request, as a retry does.
            redirect=False,
        )

    def store(self, sent_at: datetime, response: urllib3.BaseHTTPResponse) -> None:
        rows = _parse_rows(response)
        with self._write_state.lock:
            changed_ids = self._store_rows(rows, sent_at)

        # Outside the lock, because a Redis that does not answer would otherwise hold up
        # every other response.
        try:
            IntradayPricesCacheManager.delete_many(changed_ids)
        except RedisError as e:
            # The quotes are stored, so the request still counts as a success. If it did
            # not, the command would keep fetching the same stocks while Redis is down.
            logger.warning("Failed to delete cached intraday prices: %r", e)

    def _store_rows(self, rows: list[dict], sent_at: datetime) -> list[str]:
        """Returns the IDs of the markets and stocks whose intraday points changed."""
        quotes: list[tuple[Security, _QuoteTime]] = []
        stock_points: list[tuple[StockPricePerMinute, _QuoteTime]] = []
        index_points: list[tuple[MarketIndexPerMinute, _QuoteTime]] = []
        for row in rows:
            try:
                security_id = row["c"]
                if not security_id:
                    continue

                if datetime.strptime(row["d"], "%Y%m%d").date() != sent_at.date():
                    continue

                quote_time = _QuoteTime(_parse_quoted_at(row), sent_at)
                if (market_id := _INDEX_ID_TO_MARKET_ID.get(security_id)) is not None:
                    index_points.extend(
                        (point, quote_time)
                        for point in _make_index_points(row, market_id, sent_at)
                    )
                    self.newest_index_quoted_at = max(
                        self.newest_index_quoted_at or quote_time.quoted_at,
                        quote_time.quoted_at,
                    )
                    continue

                price = _determine_price(row)
                if price is None:
                    continue

                quotes.append((_make_quote(row, price, sent_at), quote_time))
                stock_points.extend(
                    (point, quote_time)
                    for point in _make_stock_points(row, price, sent_at)
                )
            except Exception:
                logger.exception("Skipped a realtime row: %s", row)

        self._write_state.write_newer(quotes, _store_quotes)
        written_stock_points = self._write_state.write_newer(
            stock_points, _store_stock_points
        )
        written_index_points = self._write_state.write_newer(
            index_points, _store_index_points
        )
        return list(
            {point.security_id for point in written_stock_points}
            | {point.market for point in written_index_points}
        )


def fetch_and_store_realtime_quotes() -> None:
    fetcher = RealtimeQuoteFetcher()
    now = timezone.localtime()
    end_at = datetime.combine(now.date(), _REALTIME_FETCH_END, tzinfo=now.tzinfo)

    logger.info(
        "Fetching realtime quotes of %d stocks until %s.",
        len(fetcher.stock_id_to_symbol),
        end_at.strftime("%H:%M"),
    )
    viewed_stocks_reader = _ViewedStocksReader()
    stock_picker = _StockPicker(fetcher.stock_id_to_symbol, now)
    request_stats = _RequestStats()
    request_slots = _RequestSlots(_REALTIME_MAX_REQUESTS_IN_FLIGHT)
    next_request_at = monotonic()
    next_summary_at = next_request_at + _SUMMARY_INTERVAL_SECONDS
    with ThreadPoolExecutor(max_workers=_REALTIME_MAX_REQUESTS_IN_FLIGHT) as executor:
        while True:
            sleep(max(0.0, next_request_at - monotonic()))
            in_flight = request_slots.take()
            viewed_stock_ids = (
                viewed_stocks_reader.read() & fetcher.stock_id_to_symbol.keys()
            )
            sent_at = timezone.localtime()
            is_over = sent_at >= end_at
            if is_over or monotonic() >= next_summary_at:
                next_summary_at += _SUMMARY_INTERVAL_SECONDS
                _log_summary(
                    request_stats,
                    stock_picker,
                    viewed_stock_ids,
                    len(fetcher.stock_id_to_symbol),
                    fetcher.newest_index_quoted_at,
                    sent_at,
                )
            if is_over:
                request_slots.give_back()
                logger.info("Stopped sending realtime requests at %s.", end_at)
                return

            request_stats.add_request(in_flight)
            executor.submit(
                _fetch_and_store_stocks,
                fetcher,
                stock_picker.pick(viewed_stock_ids, sent_at),
                sent_at,
                stock_picker,
                request_stats,
                request_slots,
            )
            next_request_at = monotonic() + _REALTIME_REQUEST_INTERVAL_SECONDS


class _QuoteTime(NamedTuple):
    """
    Orders the quotes of a stock or an index, the newest last (MKT-R1). When a request
    was sent only breaks ties. Seen from TWSE's realtime API: a request sent 2 seconds
    after another came back with an index value 8 seconds older.
    """

    quoted_at: datetime
    sent_at: datetime


class _RealtimeWriteState:
    """
    The time of the quote each record was last written from, so that an older
    quote neither overwrites a newer one nor makes a later point of the same
    series (MKT-R1). Keeping the times in memory relies on the constraint
    recorded under "Scheduler 執行的 Cron Job" in
    docs/specs/architecture/deployment.md.
    """

    def __init__(self) -> None:
        # Held until the records of a response are written.
        self.lock = Lock()
        self._series_to_quote_times: defaultdict[tuple, dict[int, _QuoteTime]] = (
            defaultdict(dict)
        )

    def write_newer[T: _Record](
        self, records: Iterable[tuple[T, _QuoteTime]], write: Callable[[list[T]], None]
    ) -> list[T]:
        """Returns the records written."""
        newer = [
            (record, quote_time)
            for record, quote_time in records
            if self._is_newest(record, quote_time)
        ]
        written = [record for record, _ in newer]
        if written:
            write(written)
            for record, quote_time in newer:
                series, number = self._get_key(record)
                self._series_to_quote_times[series][number] = quote_time
        return written

    def _is_newest(self, record: _Record, quote_time: _QuoteTime) -> bool:
        series, number = self._get_key(record)
        return all(
            quote_time > written_from
            for written_number, written_from in self._series_to_quote_times[
                series
            ].items()
            if written_number <= number
        )

    @staticmethod
    def _get_key(record: _Record) -> tuple[tuple, int]:
        """Returns the series of the record and its number in the series."""
        match record:
            case Security():
                return (Security, record.pk), 0
            case StockPricePerMinute():
                return (StockPricePerMinute, record.security_id), record.number
            case MarketIndexPerMinute():
                return (MarketIndexPerMinute, record.market), record.number


class _ViewedStocksReader:
    def __init__(self) -> None:
        self._next_read_at = monotonic()

    def read(self) -> set[str]:
        if monotonic() < self._next_read_at:
            return set()

        try:
            return get_viewed_stock_ids()
        except RedisError as e:
            # Each read of a Redis that does not answer takes 10 seconds, in which no
            # request is sent.
            self._next_read_at = monotonic() + _VIEWED_STOCKS_RETRY_SECONDS
            logger.warning(
                "Failed to read viewed stocks, next try in %d s: %r",
                _VIEWED_STOCKS_RETRY_SECONDS,
                e,
            )
            return set()


class _StockPicker:
    """Picks the stocks of each request by the rules of MKT-R26."""

    def __init__(self, stock_ids: Iterable[str], started_at: datetime) -> None:
        self._lock = Lock()
        self._stock_ids = list(stock_ids)
        self._started_at = started_at
        self._stock_id_to_sent_at: dict[str, datetime] = {}
        self._stock_id_to_fetched_at: dict[str, datetime] = {}
        self._did_pick_viewed = False

    def pick(self, viewed_stock_ids: Collection[str], now: datetime) -> list[str]:
        with self._lock:
            self._did_pick_viewed = bool(viewed_stock_ids) and not self._did_pick_viewed
            stock_ids = heapq.nsmallest(
                _REALTIME_STOCKS_PER_REQUEST,
                viewed_stock_ids if self._did_pick_viewed else self._stock_ids,
                key=lambda stock_id: self._get_priority(stock_id, now),
            )
            self._stock_id_to_sent_at.update(dict.fromkeys(stock_ids, now))
        return stock_ids

    def mark_fetched(self, stock_ids: Iterable[str], sent_at: datetime) -> None:
        with self._lock:
            for stock_id in stock_ids:
                self._stock_id_to_fetched_at[stock_id] = max(
                    self._stock_id_to_fetched_at.get(stock_id, sent_at), sent_at
                )

    def count_fresh(self, stock_ids: Iterable[str], now: datetime) -> int:
        with self._lock:
            return sum(
                now - self._stock_id_to_fetched_at[stock_id] <= _FRESH_FOR
                for stock_id in stock_ids
                if stock_id in self._stock_id_to_fetched_at
            )

    def count_stale(self, now: datetime) -> int:
        with self._lock:
            return sum(
                now - self._stock_id_to_fetched_at.get(stock_id, self._started_at)
                > _STALE_AFTER
                for stock_id in self._stock_ids
            )

    def _get_priority(self, stock_id: str, now: datetime) -> tuple[int, datetime]:
        sent_at = self._stock_id_to_sent_at.get(stock_id)
        if sent_at is not None and now - sent_at < _RECENTLY_SENT:
            return (2, sent_at)

        fetched_at = self._stock_id_to_fetched_at.get(stock_id)
        return (0, self._started_at) if fetched_at is None else (1, fetched_at)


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


class _RequestStats:
    def __init__(self) -> None:
        self._lock = Lock()
        self._reset()

    def add_request(self, in_flight: int) -> None:
        with self._lock:
            self._sent += 1
            self._most_in_flight = max(self._most_in_flight, in_flight)

    def add_response(self, seconds: float) -> None:
        with self._lock:
            self._slowest_response_seconds = max(
                self._slowest_response_seconds, seconds
            )

    def add_failure(self) -> None:
        with self._lock:
            self._failed += 1

    def pop(self) -> tuple[int, int, float, int]:
        """
        Returns the requests sent, the requests failed, the seconds the slowest response
        took, and the most requests in flight, all since the last call.
        """
        with self._lock:
            stats = (
                self._sent,
                self._failed,
                self._slowest_response_seconds,
                self._most_in_flight,
            )
            self._reset()
        return stats

    def _reset(self) -> None:
        self._sent = 0
        self._failed = 0
        self._slowest_response_seconds = 0.0
        self._most_in_flight = 0


def _make_ssl_context() -> ssl.SSLContext:
    context = ssl.create_default_context()
    # Since Python 3.13 the default context has this flag, which rejects the
    # certificates TWSE's realtime API sends, because one has no Subject Key Identifier.
    # Without it, the chain and the host name are still verified.
    context.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return context


def _fetch_and_store_stocks(
    fetcher: RealtimeQuoteFetcher,
    stock_ids: list[str],
    sent_at: datetime,
    stock_picker: _StockPicker,
    request_stats: _RequestStats,
    request_slots: _RequestSlots,
) -> None:
    try:
        started_at = monotonic()
        response = fetcher.request(stock_ids)
        request_stats.add_response(monotonic() - started_at)
        fetcher.store(sent_at, response)
        stock_picker.mark_fetched(stock_ids, sent_at)
    except (urllib3.exceptions.HTTPError, RealtimeResponseError) as e:
        request_stats.add_failure()
        logger.warning(
            "Failed realtime request for %d stocks sent at %s: %r",
            len(stock_ids),
            sent_at.strftime("%H:%M:%S"),
            e,
        )
    except Exception:
        request_stats.add_failure()
        logger.exception(
            "Failed to store the realtime quotes of %d stocks requested at %s",
            len(stock_ids),
            sent_at.strftime("%H:%M:%S"),
        )
    finally:
        connections.close_all()
        request_slots.give_back()


def _log_summary(
    request_stats: _RequestStats,
    stock_picker: _StockPicker,
    viewed_stock_ids: Collection[str],
    stock_count: int,
    newest_index_quoted_at: datetime | None,
    now: datetime,
) -> None:
    sent, failed, slowest_response_seconds, most_in_flight = request_stats.pop()
    logger.info(
        "Realtime summary: %d requests sent, %d failed, slowest response %.1f s, at most "
        "%d in flight; %d of %d viewed stocks fetched in the last %d s; %d of %d stocks "
        "not fetched for over %d s; newest index value from %s.",
        sent,
        failed,
        slowest_response_seconds,
        most_in_flight,
        stock_picker.count_fresh(viewed_stock_ids, now),
        len(viewed_stock_ids),
        _FRESH_FOR.total_seconds(),
        stock_picker.count_stale(now),
        stock_count,
        _STALE_AFTER.total_seconds(),
        # TWSE's own delay, which the fetch times above leave out.
        f"{newest_index_quoted_at:%H:%M:%S}" if newest_index_quoted_at else None,
    )


def _parse_rows(response: urllib3.BaseHTTPResponse) -> list[dict]:
    if response.status != HTTPStatus.OK:
        raise RealtimeResponseError(f"HTTP {response.status}")
    # Seen from TWSE's realtime API: a body that is only line feeds.
    if not response.data.strip():
        raise RealtimeResponseError("empty body")

    try:
        payload = response.json()
    except ValueError as e:
        raise RealtimeResponseError(
            f"not JSON, {len(response.data)} bytes: {response.data[:80]!r}"
        ) from e
    if payload.get("rtcode") != _TWSE_REALTIME_OK:
        raise RealtimeResponseError(
            f"rtcode {payload.get('rtcode')}: {payload.get('rtmessage')}"
        )

    return payload["msgArray"]


def _parse_quoted_at(row: dict) -> datetime:
    return datetime.fromtimestamp(
        int(row["tlong"]) / 1000, tz=timezone.get_current_timezone()
    )


def _parse_quote_price(value: str | None) -> float | None:
    if value in (None, "-") or (price := round(float(value), 2)) <= 0:
        return None
    return price


def _parse_quote_prices(value: str | None) -> list[float]:
    """
    Returns the prices of a TWSE bid or ask list, such as "0.0000_101.5_102.0_",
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
    # Rounded to the nearest minute (MKT-R5).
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
    return (
        math.ceil(minutes_after_opening / _INTRADAY_SLOT_MINUTES)
        * _INTRADAY_SLOT_MINUTES
    )


def _make_quote(row: dict, price: float, sent_at: datetime) -> Security:
    lots = row.get("v")
    return Security(
        pk=row["c"],
        quote_date=sent_at.date(),
        quantity=int(lots) * 1000 if lots not in (None, "-") else 0,
        price=price,
        fluct_price=_get_fluct_price(row, price),
    )


def _make_stock_points(
    row: dict, price: float, sent_at: datetime
) -> list[StockPricePerMinute]:
    slot = _get_intraday_five_minute_slot(sent_at)
    if slot is None:
        return []

    number_to_price = {}
    # The 09:00 point is the opening price, which TWSE keeps reporting (MKT-R6).
    if slot <= _INTRADAY_SLOT_MINUTES:
        number_to_price[0] = _parse_quote_price(row.get("o"))
    if slot > 0:
        number_to_price[slot] = price
    return [
        StockPricePerMinute(
            security_id=row["c"],
            date=sent_at.date(),
            number=number,
            price=point_price,
            fluct_price=_get_fluct_price(row, point_price),
        )
        for number, point_price in number_to_price.items()
        if point_price is not None
    ]


def _make_index_points(
    row: dict, market_id: str, sent_at: datetime
) -> list[MarketIndexPerMinute]:
    minutes_after_opening = _get_minutes_after_opening(sent_at)
    # An index takes only the value TWSE reports (MKT-R5). The stock fallback of MKT-R2
    # would end at yesterday's close, because an index quote has only "z" and "y" (seen
    # in the TWSE realtime API), and overwrite the closing point.
    index_value = _parse_quote_price(row.get("z"))
    if minutes_after_opening is None or index_value is None:
        return []

    return [
        MarketIndexPerMinute(
            market=market_id,
            date=sent_at.date(),
            number=minutes_after_opening,
            price=index_value,
            fluct_price=_get_fluct_price(row, index_value),
        )
    ]


def _get_fluct_price(row: dict, price: float) -> float:
    return round(price - (_parse_quote_price(row.get("y")) or 0.0), 2)


def _store_quotes(quotes: list[Security]) -> None:
    Security.objects.bulk_update(
        quotes, ["quote_date", "quantity", "price", "fluct_price"]
    )


def _store_stock_points(points: list[StockPricePerMinute]) -> None:
    with transaction.atomic():
        StockPricePerMinute.objects.filter(
            security_id__in={point.security_id for point in points}
        ).exclude(date=points[0].date).delete()
        StockPricePerMinute.objects.bulk_create(
            points,
            update_conflicts=True,
            update_fields=["price", "fluct_price"],
            unique_fields=["security_id", "date", "number"],
        )


def _store_index_points(points: list[MarketIndexPerMinute]) -> None:
    with transaction.atomic():
        MarketIndexPerMinute.objects.filter(
            market__in={point.market for point in points}
        ).exclude(date=points[0].date).delete()
        MarketIndexPerMinute.objects.bulk_create(
            points,
            update_conflicts=True,
            update_fields=["price", "fluct_price"],
            unique_fields=["market", "date", "number"],
        )

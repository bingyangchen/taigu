import heapq
import json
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

from main.market import MARKET_CLOSE_MINUTE, Market, ThirdPartyApi
from main.market.cache import IntradayPricesCacheManager
from main.market.models import MarketIndexPerMinute, Security, StockPricePerMinute
from main.market.services.viewed_securities import get_viewed_security_ids

logger = logging.getLogger(__name__)

_INDEX_ID_TO_MARKET_ID = {"t00": Market.TSE, "o00": Market.OTC}
_INDEX_SYMBOLS = [
    f"{market_id}_{index_id}.tw"
    for index_id, market_id in _INDEX_ID_TO_MARKET_ID.items()
]
_INTRADAY_SLOT_MINUTES = 5

# Seen from TWSE's realtime API in trading hours: the more symbols a request has, the
# more often it fails and the later the reply comes. With only 25 securities a request,
# many would go more than 5 minutes without a fetch and miss an intraday point (MKT-R6).
# Full discussion in docs/plans/archive/0031-viewed-stocks-first.md.
_REALTIME_SECURITIES_PER_REQUEST = 50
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
# TWSE publishes the last quotes of the day, the closing indices, at 13:33 (MKT-R5).
_CLOSES_PUBLISHED_BY = time(13, 35)
_TWSE_REALTIME_OK = "0000"

_RECENTLY_SENT = timedelta(seconds=30)
_VIEWED_SECURITIES_RETRY_SECONDS = 60
_SUMMARY_INTERVAL_SECONDS = 60
_OUTAGE_SECONDS = 600
# The Standard plan's update interval.
_FRESH_FOR = timedelta(seconds=30)
_STALE_AFTER = timedelta(minutes=_INTRADAY_SLOT_MINUTES)

type _Record = Security | StockPricePerMinute | MarketIndexPerMinute


class RealtimeResponseError(Exception):
    pass


class RealtimeQuoteFetcher:
    def __init__(self) -> None:
        self.security_id_to_symbol = {
            security_id: f"{market_id}_{security_id}.tw"
            for security_id, market_id in Security.objects.filter(
                market__isnull=False, is_delisted=False
            ).values_list("pk", "market")
        }
        self._write_state = _RealtimeWriteState()
        # Not requests, which loads the CA certificates again for every connection even
        # when its adapter is given an SSL context. Full discussion in
        # docs/plans/archive/0031-viewed-stocks-first.md.
        self._http = urllib3.PoolManager(
            maxsize=_REALTIME_MAX_REQUESTS_IN_FLIGHT,
            # By default urllib3 at once resends a failed request and follows a
            # redirect, which would exceed TWSE's rate limit and put the failed
            # securities before the others (MKT-R26).
            retries=False,
            timeout=urllib3.Timeout(
                connect=_REALTIME_CONNECT_TIMEOUT_SECONDS,
                read=_REALTIME_READ_TIMEOUT_SECONDS,
            ),
            headers=urllib3.make_headers(accept_encoding=True),
            ssl_context=_make_ssl_context(),
        )

    def request(self, security_ids: Iterable[str]) -> urllib3.BaseHTTPResponse:
        symbols = [
            *_INDEX_SYMBOLS,
            *(self.security_id_to_symbol[security_id] for security_id in security_ids),
        ]
        return self._http.request(
            "GET", f"{ThirdPartyApi.realtime['stock']}{'|'.join(symbols)}"
        )

    def store(self, sent_at: datetime, response: urllib3.BaseHTTPResponse) -> None:
        rows = _parse_rows(response)
        changed_ids = self._store_rows(rows, sent_at)

        try:
            IntradayPricesCacheManager.delete_many(changed_ids)
        except RedisError as e:
            # The quotes are stored, so the request still counts as a success. If it did
            # not, the command would keep fetching the same securities while Redis is
            # down.
            logger.warning("Failed to delete cached intraday prices: %r", e)

    def _store_rows(self, rows: list[dict], sent_at: datetime) -> list[str]:
        quotes: list[tuple[Security, _QuoteTime]] = []
        security_points: list[tuple[StockPricePerMinute, _QuoteTime]] = []
        index_points: list[tuple[MarketIndexPerMinute, _QuoteTime]] = []
        ids_missing_traded_price: set[str] = set()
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
                        for point in _make_index_points(row, market_id, quote_time)
                    )
                    continue

                price = _parse_last_traded_price(row)
                if price is None:
                    price = _determine_price_from_bids_and_asks(row)
                    if price is None:
                        continue

                    if _parse_quantity(row) > 0:
                        price = _limit_to_day_range(price, row)
                        ids_missing_traded_price.add(security_id)

                quotes.append((_make_quote(row, price, sent_at), quote_time))
                security_points.extend(
                    (point, quote_time)
                    for point in _make_security_points(row, price, quote_time)
                )
            except Exception:
                logger.exception("Skipped a realtime row: %s", row)

        return self._write_state.write_newer(
            quotes, security_points, index_points, ids_missing_traded_price
        )

    def get_ids_missing_traded_price(self) -> frozenset[str]:
        return self._write_state.ids_missing_traded_price


def fetch_and_store_realtime_quotes() -> None:
    fetcher = RealtimeQuoteFetcher()
    now = timezone.localtime()
    end_at = datetime.combine(now.date(), _REALTIME_FETCH_END, tzinfo=now.tzinfo)

    logger.info(
        "Fetching realtime quotes of %d securities until %s.",
        len(fetcher.security_id_to_symbol),
        end_at.strftime("%H:%M"),
    )
    viewed_securities_reader = _ViewedSecuritiesReader()
    security_picker = _SecurityPicker(fetcher.security_id_to_symbol, now)
    request_stats = _RequestStats()
    request_slots = _RequestSlots(_REALTIME_MAX_REQUESTS_IN_FLIGHT)
    next_request_at = monotonic()
    next_summary_at = next_request_at + _SUMMARY_INTERVAL_SECONDS
    with ThreadPoolExecutor(max_workers=_REALTIME_MAX_REQUESTS_IN_FLIGHT) as executor:
        while True:
            sleep(max(0.0, next_request_at - monotonic()))
            in_flight = request_slots.take()
            viewed_security_ids = (
                viewed_securities_reader.read() & fetcher.security_id_to_symbol.keys()
            )
            sent_at = timezone.localtime()
            is_over = sent_at >= end_at
            if is_over or monotonic() >= next_summary_at:
                next_summary_at += _SUMMARY_INTERVAL_SECONDS
                _log_summary(
                    request_stats,
                    security_picker,
                    viewed_security_ids,
                    len(fetcher.get_ids_missing_traded_price()),
                    len(fetcher.security_id_to_symbol),
                    sent_at,
                )
                _log_outage(request_stats)
            if is_over:
                request_slots.give_back()
                logger.info("Stopped sending realtime requests at %s.", end_at)
                break

            request_stats.add_request(in_flight)
            executor.submit(
                _fetch_and_store_securities,
                fetcher,
                security_picker.pick(viewed_security_ids, sent_at),
                sent_at,
                security_picker,
                request_stats,
                request_slots,
            )
            next_request_at = monotonic() + _REALTIME_REQUEST_INTERVAL_SECONDS

    closes_published_by = datetime.combine(
        now.date(), _CLOSES_PUBLISHED_BY, tzinfo=now.tzinfo
    )
    if count := security_picker.count_not_fetched_since(closes_published_by):
        logger.error(
            "%d of %d securities were not fetched after their closes were published, so "
            "their closes of today, and the closing indices, may be wrong. Correct them "
            "tomorrow with correct_securities_history and "
            "correct_market_indices_history.",
            count,
            len(fetcher.security_id_to_symbol),
        )
    if ids := fetcher.get_ids_missing_traded_price():
        logger.error(
            "TWSE has not reported the traded prices of %d securities, such as %s, so "
            "their closes of today will be estimates. Correct them tomorrow with "
            "correct_securities_history.",
            len(ids),
            min(ids),
        )


class _QuoteTime(NamedTuple):
    """The order of the fields decides which quote is newer (MKT-R1)."""

    quoted_at: datetime
    sent_at: datetime


class _RealtimeWriteState:
    def __init__(self) -> None:
        self._lock = Lock()
        # Keeping these in memory relies on the constraint recorded under "Scheduler
        # 執行的 Cron Job" in docs/specs/architecture/deployment.md.
        self._series_to_quote_times: defaultdict[tuple, dict[int, _QuoteTime]] = (
            defaultdict(dict)
        )
        # Replaced as a whole on every write, so that reading it needs no lock: a slow
        # write would otherwise delay the next request (MKT-R1).
        self.ids_missing_traded_price: frozenset[str] = frozenset()

    def write_newer(
        self,
        quotes: Iterable[tuple[Security, _QuoteTime]],
        security_points: Iterable[tuple[StockPricePerMinute, _QuoteTime]],
        index_points: Iterable[tuple[MarketIndexPerMinute, _QuoteTime]],
        ids_missing_traded_price: set[str],
    ) -> list[str]:
        # Locked once for all three writes, because a thread keeps the database
        # connection that its first write opens. With a lock for each write, every
        # thread waiting here would hold a connection.
        with self._lock:
            written_ids = {
                quote.pk for quote in self._write_newer(quotes, _store_quotes)
            }
            self.ids_missing_traded_price = (
                self.ids_missing_traded_price - written_ids
            ) | (ids_missing_traded_price & written_ids)
            written_security_points = self._write_newer(
                security_points, _store_security_points
            )
            written_index_points = self._write_newer(index_points, _store_index_points)
        return [
            *{point.security_id for point in written_security_points},
            *{point.market for point in written_index_points},
        ]

    def _write_newer[T: _Record](
        self, records: Iterable[tuple[T, _QuoteTime]], write: Callable[[list[T]], None]
    ) -> list[T]:
        newer = [
            (record, quote_time)
            for record, quote_time in records
            if self._is_newest(record, quote_time)
        ]
        written = [record for record, _ in newer]
        if written:
            write(written)
            for record, quote_time in newer:
                series, number = _get_series_and_number(record)
                self._series_to_quote_times[series][number] = quote_time
        return written

    def _is_newest(self, record: _Record, quote_time: _QuoteTime) -> bool:
        series, number = _get_series_and_number(record)
        # The earlier points count too (MKT-R27).
        return all(
            quote_time > written_from
            for written_number, written_from in self._series_to_quote_times[
                series
            ].items()
            if written_number <= number
        )


class _ViewedSecuritiesReader:
    def __init__(self) -> None:
        self._next_read_at = monotonic()

    def read(self) -> set[str]:
        if monotonic() < self._next_read_at:
            return set()

        try:
            return get_viewed_security_ids()
        except RedisError as e:
            # Each read of a Redis that does not answer takes 10 seconds, in which no
            # request is sent.
            self._next_read_at = monotonic() + _VIEWED_SECURITIES_RETRY_SECONDS
            logger.warning(
                "Failed to read viewed securities, next try in %d s: %r",
                _VIEWED_SECURITIES_RETRY_SECONDS,
                e,
            )
            return set()


class _SecurityPicker:
    """Picks the securities of each request by the rules of MKT-R26."""

    def __init__(self, security_ids: Iterable[str], started_at: datetime) -> None:
        self._lock = Lock()
        self._security_ids = list(security_ids)
        self._started_at = started_at
        self._security_id_to_sent_at: dict[str, datetime] = {}
        self._security_id_to_fetched_at: dict[str, datetime] = {}
        self._did_pick_viewed = False

    def pick(self, viewed_security_ids: Collection[str], now: datetime) -> list[str]:
        with self._lock:
            self._did_pick_viewed = (
                bool(viewed_security_ids) and not self._did_pick_viewed
            )
            security_ids = heapq.nsmallest(
                _REALTIME_SECURITIES_PER_REQUEST,
                viewed_security_ids if self._did_pick_viewed else self._security_ids,
                key=lambda security_id: self._determine_priority(security_id, now),
            )
            self._security_id_to_sent_at.update(dict.fromkeys(security_ids, now))
        return security_ids

    def mark_fetched(self, security_ids: Iterable[str], sent_at: datetime) -> None:
        with self._lock:
            for security_id in security_ids:
                self._security_id_to_fetched_at[security_id] = max(
                    self._security_id_to_fetched_at.get(security_id, sent_at), sent_at
                )

    def count_fresh(self, security_ids: Iterable[str], now: datetime) -> int:
        with self._lock:
            return sum(
                now - self._security_id_to_fetched_at[security_id] <= _FRESH_FOR
                for security_id in security_ids
                if security_id in self._security_id_to_fetched_at
            )

    def count_stale(self, now: datetime) -> int:
        with self._lock:
            return sum(
                now - self._security_id_to_fetched_at.get(security_id, self._started_at)
                > _STALE_AFTER
                for security_id in self._security_ids
            )

    def count_not_fetched_since(self, moment: datetime) -> int:
        with self._lock:
            return sum(
                security_id not in self._security_id_to_fetched_at
                or self._security_id_to_fetched_at[security_id] < moment
                for security_id in self._security_ids
            )

    def _determine_priority(
        self, security_id: str, now: datetime
    ) -> tuple[int, datetime]:
        sent_at = self._security_id_to_sent_at.get(security_id)
        if sent_at is not None and now - sent_at < _RECENTLY_SENT:
            return (2, sent_at)

        fetched_at = self._security_id_to_fetched_at.get(security_id)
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
        self._last_success_at = monotonic()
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

    def add_success(self) -> None:
        with self._lock:
            self._last_success_at = monotonic()

    def get_seconds_since_success(self) -> float:
        with self._lock:
            return monotonic() - self._last_success_at

    def add_failure(self) -> None:
        with self._lock:
            self._failed += 1

    def pop(self) -> tuple[int, int, float, int]:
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
    # Workaround: since Python 3.13 the default context has this flag, which rejects the
    # certificates TWSE's realtime API sends, because one has no Subject Key Identifier.
    # Without it, the chain and the host name are still verified. Remove this line once
    # a default context accepts TWSE's certificates.
    context.verify_flags &= ~ssl.VERIFY_X509_STRICT
    return context


def _get_series_and_number(record: _Record) -> tuple[tuple, int]:
    match record:
        case Security():
            return (Security, record.pk), 0
        case StockPricePerMinute():
            return (StockPricePerMinute, record.security_id), record.number
        case MarketIndexPerMinute():
            return (MarketIndexPerMinute, record.market), record.number


def _fetch_and_store_securities(
    fetcher: RealtimeQuoteFetcher,
    security_ids: list[str],
    sent_at: datetime,
    security_picker: _SecurityPicker,
    request_stats: _RequestStats,
    request_slots: _RequestSlots,
) -> None:
    try:
        started_at = monotonic()
        response = fetcher.request(security_ids)
        request_stats.add_response(monotonic() - started_at)
        fetcher.store(sent_at, response)
        security_picker.mark_fetched(security_ids, sent_at)
        request_stats.add_success()
    except (urllib3.exceptions.HTTPError, RealtimeResponseError) as e:
        request_stats.add_failure()
        logger.warning(
            "Failed realtime request for %d securities sent at %s: %r",
            len(security_ids),
            sent_at.strftime("%H:%M:%S"),
            e,
        )
    except Exception:
        request_stats.add_failure()
        logger.exception(
            "Failed to store the realtime quotes of %d securities requested at %s",
            len(security_ids),
            sent_at.strftime("%H:%M:%S"),
        )
    finally:
        connections.close_all()
        request_slots.give_back()


def _log_summary(
    request_stats: _RequestStats,
    security_picker: _SecurityPicker,
    viewed_security_ids: Collection[str],
    estimated_price_count: int,
    security_count: int,
    now: datetime,
) -> None:
    sent, failed, slowest_response_seconds, most_in_flight = request_stats.pop()
    logger.info(
        "Realtime summary: %d requests sent, %d failed, slowest response %.1f s, at most "
        "%d in flight; %d of %d viewed securities fetched in the last %d s; %d "
        "securities with an estimated price; %d of %d securities not fetched for over "
        "%d s.",
        sent,
        failed,
        slowest_response_seconds,
        most_in_flight,
        security_picker.count_fresh(viewed_security_ids, now),
        len(viewed_security_ids),
        _FRESH_FOR.total_seconds(),
        estimated_price_count,
        security_picker.count_stale(now),
        security_count,
        _STALE_AFTER.total_seconds(),
    )


def _log_outage(request_stats: _RequestStats) -> None:
    seconds = request_stats.get_seconds_since_success()
    if seconds >= _OUTAGE_SECONDS:
        logger.error("No realtime request has succeeded for %d s.", seconds)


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


def _parse_quantity(row: dict) -> int:
    lots = row.get("v")
    return int(lots) * 1000 if lots not in (None, "-") else 0


def _parse_last_traded_price(row: dict) -> float | None:
    # "z" has no price when nothing traded in the latest match. TWSE does not document
    # its realtime API, so this follows the website it serves from the same host, which
    # then shows "trade", the last trade of the day.
    if (latest_match_price := _parse_quote_price(row.get("z"))) is not None:
        return latest_match_price
    last_trade = row.get("trade") or {}
    # Seen from the API on 2026-12-30: one row had the JSON text of the object instead.
    if isinstance(last_trade, str):
        last_trade = json.loads(last_trade)
    return _parse_quote_price(last_trade.get("z"))


def _determine_price_from_bids_and_asks(row: dict) -> float | None:
    if (yesterday_price := _parse_quote_price(row.get("y"))) is None:
        return None
    bid_prices = _parse_quote_prices(row.get("b"))
    if bid_prices and (highest_bid := max(bid_prices)) > yesterday_price:
        return highest_bid
    ask_prices = _parse_quote_prices(row.get("a"))
    if ask_prices and (lowest_ask := min(ask_prices)) < yesterday_price:
        return lowest_ask
    return yesterday_price


def _limit_to_day_range(price: float, row: dict) -> float:
    # TWSE reports both for every security traded today (seen in its realtime API).
    return min(max(price, float(row["l"])), float(row["h"]))


def _calculate_minutes_after_opening(moment: datetime) -> int:
    # See MKT-R5 for the rounding and the limits.
    rounded = moment + timedelta(seconds=30)
    minutes_after_opening = (rounded.hour - 9) * 60 + rounded.minute
    return min(max(minutes_after_opening, 0), MARKET_CLOSE_MINUTE)


def _calculate_point_numbers(quote_time: _QuoteTime, interval_minutes: int) -> range:
    # See MKT-R27 for why a quote covers several points.
    quoted_number, sent_number = (
        math.ceil(_calculate_minutes_after_opening(moment) / interval_minutes)
        * interval_minutes
        for moment in quote_time
    )
    last_number = max(quoted_number, sent_number)
    return range(quoted_number, last_number + 1, interval_minutes)


def _make_quote(row: dict, price: float, sent_at: datetime) -> Security:
    return Security(
        pk=row["c"],
        quote_date=sent_at.date(),
        quantity=_parse_quantity(row),
        price=price,
        fluct_price=_calculate_fluct_price(row, price),
    )


def _make_security_points(
    row: dict, price: float, quote_time: _QuoteTime
) -> list[StockPricePerMinute]:
    numbers = _calculate_point_numbers(quote_time, _INTRADAY_SLOT_MINUTES)
    number_to_price = dict.fromkeys(numbers, price)
    # See MKT-R6 for the 09:00 point.
    if numbers.start <= _INTRADAY_SLOT_MINUTES:
        number_to_price[0] = _parse_quote_price(row.get("o")) or price
    return [
        StockPricePerMinute(
            security_id=row["c"],
            date=quote_time.sent_at.date(),
            number=number,
            price=point_price,
            fluct_price=_calculate_fluct_price(row, point_price),
        )
        for number, point_price in number_to_price.items()
    ]


def _make_index_points(
    row: dict, market_id: str, quote_time: _QuoteTime
) -> list[MarketIndexPerMinute]:
    # An index takes only the value TWSE reports (MKT-R5). The fallback that MKT-R2 has
    # for securities would end at yesterday's close, because an index quote has no bids
    # or asks (seen in the TWSE realtime API), and overwrite the closing point.
    index_value = _parse_quote_price(row.get("z"))
    if index_value is None:
        return []

    return [
        MarketIndexPerMinute(
            market=market_id,
            date=quote_time.sent_at.date(),
            number=number,
            price=index_value,
            fluct_price=_calculate_fluct_price(row, index_value),
        )
        for number in _calculate_point_numbers(quote_time, interval_minutes=1)
    ]


def _calculate_fluct_price(row: dict, price: float) -> float:
    return round(price - (_parse_quote_price(row.get("y")) or 0.0), 2)


def _store_quotes(quotes: list[Security]) -> None:
    Security.objects.bulk_update(
        quotes, ["quote_date", "quantity", "price", "fluct_price"]
    )


def _store_security_points(points: list[StockPricePerMinute]) -> None:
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

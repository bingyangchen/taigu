from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import date, datetime, time, timedelta
from itertools import pairwise
from threading import Lock
from typing import NamedTuple, Self
from unittest.mock import Mock, patch

import pytest
import requests
from requests import ConnectTimeout, ReadTimeout

from main.market import Market, ThirdPartyApi
from main.market.models import (
    History,
    MarketIndexPerMinute,
    Security,
    StockPricePerMinute,
)
from main.market.services.realtime_quotes import (
    _REALTIME_REQUEST_INTERVAL_SECONDS,
    RealtimeQuoteFetcher,
    _bulk_store_security_price_per_minute,
    _get_intraday_five_minute_slot,
    _get_minutes_after_opening,
    _store_market_index_per_minute,
    fetch_and_store_realtime_quotes,
)
from main.market.services.securities_history import update_securities_history
from main.market.tests.helpers import (
    TAIPEI,
    fetch_realtime_at,
    make_realtime_quote,
    make_realtime_response,
    received_at,
    taipei_time,
)


@pytest.mark.django_db
class TestStoreMarketIndexPerMinute:
    @pytest.mark.parametrize("market_id", [Market.TSE, Market.OTC])
    @patch("main.market.cache.IntradayPricesCacheManager.delete")
    def test_stores_point_and_invalidates_cache(
        self, mock_delete_cache: Mock, market_id: str
    ) -> None:
        _store_market_index_per_minute(market_id, date(2023, 12, 1), 90, 15000.0, 50.0)

        assert list(
            MarketIndexPerMinute.objects.filter(market=market_id).values_list(
                "date", "number", "price", "fluct_price"
            )
        ) == [(date(2023, 12, 1), 90, 15000.0, 50.0)]
        mock_delete_cache.assert_called_once_with(market_id)

    @patch("main.market.cache.IntradayPricesCacheManager.delete")
    def test_deletes_points_of_previous_trading_day(
        self, mock_delete_cache: Mock
    ) -> None:
        MarketIndexPerMinute.objects.create(
            market=Market.TSE,
            date=date(2023, 11, 30),
            number=270,
            price=14950.0,
            fluct_price=-50.0,
        )
        MarketIndexPerMinute.objects.create(
            market=Market.OTC,
            date=date(2023, 11, 30),
            number=270,
            price=150.0,
            fluct_price=1.0,
        )

        _store_market_index_per_minute(Market.TSE, date(2023, 12, 1), 0, 15000.0, 50.0)

        assert list(
            MarketIndexPerMinute.objects.order_by("market").values_list(
                "market", "date", "number"
            )
        ) == [(Market.OTC, date(2023, 11, 30), 270), (Market.TSE, date(2023, 12, 1), 0)]


_TRADING_DATE = date(2023, 12, 1)


def _make_realtime_quote(symbol: str, **fields: str) -> dict:
    return make_realtime_quote(symbol, _TRADING_DATE, **fields)


def _received_at(hour: int, minute: int) -> AbstractContextManager[None]:
    return received_at(taipei_time(_TRADING_DATE, hour, minute))


def _fetch_at(
    hour: int,
    minute: int,
    quotes: list[dict],
    second: int = 0,
    fetcher: RealtimeQuoteFetcher | None = None,
) -> None:
    fetch_realtime_at(taipei_time(_TRADING_DATE, hour, minute, second), quotes, fetcher)


def _get_quote(security_id: str) -> tuple:
    return Security.objects.values_list("price", "fluct_price").get(pk=security_id)


def _get_points(model: type[StockPricePerMinute] | type[MarketIndexPerMinute]) -> list:
    return list(model.objects.order_by("number").values_list("number", "price"))


@pytest.mark.django_db
class TestRealtimeQuoteFetcher:
    @pytest.fixture(autouse=True)
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    def test_requests_the_indexes_and_securities_not_delisted(self) -> None:
        Security.objects.create(id="2317", name="鴻海", market=Market.TSE)
        Security.objects.create(
            id="1234", name="已下市", market=Market.TSE, is_delisted=True
        )

        [batch] = RealtimeQuoteFetcher().batches

        assert sorted(batch) == [
            "otc_o00.tw",
            "tse_2317.tw",
            "tse_2330.tw",
            "tse_t00.tw",
        ]

    @pytest.mark.scenario("MKT-R2.1")
    def test_deal_price_is_the_price(self) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "2330", y="100.0", z="102.5", a="104.0_104.5", b="101.5_102.0"
                )
            ],
        )

        assert _get_quote("2330") == (102.5, 2.5)
        assert _get_points(StockPricePerMinute) == [(90, 102.5)]

    @pytest.mark.scenario("MKT-R2.2")
    def test_no_deal_takes_the_bid_and_ask_average(self) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "2330", y="100.0", a="0.0000_103.0_103.5", b="0.0000_101.5_102.0"
                )
            ],
        )

        assert _get_quote("2330") == (102.5, 2.5)

    def test_only_ask_with_a_zero_placeholder_takes_the_lower_limit(self) -> None:
        _fetch_at(
            10,
            30,
            [
                _make_realtime_quote(
                    "2330", y="9700.0", a="0.0000_8730.0000_8740.0000_", w="8730.0"
                )
            ],
        )

        assert _get_quote("2330") == (8730.0, -970.0)

    @pytest.mark.scenario("MKT-R2.5")
    def test_no_price_at_all_keeps_the_price(self) -> None:
        Security.objects.filter(pk="2330").update(price=98.0, fluct_price=0.0)

        _fetch_at(10, 30, [_make_realtime_quote("2330", v="-")])

        assert _get_quote("2330") == (98.0, 0.0)
        assert _get_points(StockPricePerMinute) == []

    def test_fetch_before_the_open_adds_no_point(self) -> None:
        _fetch_at(8, 59, [_make_realtime_quote("2330", y="100", z="101")], second=29)

        assert _get_quote("2330") == (101.0, 1.0)
        assert _get_points(StockPricePerMinute) == []

    @patch("main.market.services.realtime_quotes.logger")
    def test_a_bad_row_does_not_stop_the_others(self, mock_logger: Mock) -> None:
        _fetch_at(
            10,
            30,
            [
                {"c": "2317", "d": "invalid_date"},
                _make_realtime_quote("2330", y="100", z="101"),
            ],
        )

        assert mock_logger.exception.called
        assert _get_quote("2330") == (101.0, 1.0)

    @pytest.mark.scenario("MKT-R1.4")
    @patch("main.market.services.realtime_quotes._REALTIME_STOCKS_PER_BATCH", 1)
    def test_index_point_comes_from_any_batch(self) -> None:
        Security.objects.create(id="2317", name="鴻海", market=Market.TSE)
        fetcher = RealtimeQuoteFetcher()
        assert all({"tse_t00.tw", "otc_o00.tw"} <= set(b) for b in fetcher.batches)

        # The first batch's request failed, so only the second batch is stored.
        with patch("main.market.services.realtime_quotes.IntradayPricesCacheManager"):
            fetcher.store(
                1,
                taipei_time(_TRADING_DATE, 10, 30, 2),
                make_realtime_response(
                    [_make_realtime_quote("t00", y="22900", z="23000")]
                ),
            )

        assert _get_points(MarketIndexPerMinute) == [(90, 23000.0)]

    @patch("main.market.services.realtime_quotes._REALTIME_STOCKS_PER_BATCH", 1)
    def test_an_earlier_batch_answered_later_does_not_overwrite_the_index(self) -> None:
        Security.objects.create(id="2317", name="鴻海", market=Market.TSE)
        fetcher = RealtimeQuoteFetcher()

        with patch("main.market.services.realtime_quotes.IntradayPricesCacheManager"):
            for batch_index, second, index in ((1, 4, "23010"), (0, 2, "23000")):
                fetcher.store(
                    batch_index,
                    taipei_time(_TRADING_DATE, 10, 30, second),
                    make_realtime_response(
                        [_make_realtime_quote("t00", y="22900", z=index)]
                    ),
                )

        assert _get_points(MarketIndexPerMinute) == [(90, 23010.0)]

    def test_an_error_rtcode_raises(self) -> None:
        response = make_realtime_response([])
        response.json.return_value = {"rtcode": "9999", "rtmessage": "參數不足"}
        fetcher = RealtimeQuoteFetcher()

        with pytest.raises(ValueError, match="9999"):
            fetcher.store(0, taipei_time(_TRADING_DATE, 10), response)

    @pytest.mark.scenario("MKT-R1.3")
    def test_an_earlier_request_answered_later_does_not_overwrite(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        _fetch_at(
            10,
            1,
            [_make_realtime_quote("2330", y="100", z="601")],
            second=35,
            fetcher=fetcher,
        )
        _fetch_at(
            10,
            1,
            [_make_realtime_quote("2330", y="100", z="600")],
            second=5,
            fetcher=fetcher,
        )

        assert _get_quote("2330") == (601.0, 501.0)
        assert _get_points(StockPricePerMinute) == [(65, 601.0)]

    def test_an_earlier_request_answered_later_fills_its_own_point(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        _fetch_at(
            10,
            4,
            [_make_realtime_quote("t00", y="14950", z="15010")],
            second=40,
            fetcher=fetcher,
        )
        _fetch_at(
            10,
            4,
            [_make_realtime_quote("t00", y="14950", z="15000")],
            second=10,
            fetcher=fetcher,
        )

        assert _get_points(MarketIndexPerMinute) == [(64, 15000.0), (65, 15010.0)]

    @pytest.mark.scenario("MKT-R5.4")
    def test_index_fetch_time_is_rounded_to_the_minute(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, second, index in (
            (29, 45, "15000"),
            (30, 15, "15010"),
            (30, 45, "15020"),
        ):
            _fetch_at(
                10,
                minute,
                [_make_realtime_quote("t00", y="14950", z=index)],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(MarketIndexPerMinute) == [(90, 15010.0), (91, 15020.0)]

    @pytest.mark.scenario("MKT-R6.1")
    def test_two_fetches_in_one_five_minutes_make_one_point(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, price in ((29, "600"), (30, "605")):
            _fetch_at(
                13,
                minute,
                [_make_realtime_quote("2330", y="590", z=price)],
                fetcher=fetcher,
            )

        assert _get_points(StockPricePerMinute) == [(270, 605.0)]

    @pytest.mark.scenario("MKT-R6.3")
    def test_second_half_of_10_05_goes_to_the_next_point(self) -> None:
        fetcher = RealtimeQuoteFetcher()

        for minute, second, price in ((5, 5, "600"), (5, 35, "601"), (6, 5, "602")):
            _fetch_at(
                10,
                minute,
                [_make_realtime_quote("2330", y="590", z=price)],
                second=second,
                fetcher=fetcher,
            )

        assert _get_points(StockPricePerMinute) == [(65, 600.0), (70, 602.0)]


class _FakeClock:
    def __init__(self, start: datetime) -> None:
        self.now = start
        self._lock = Lock()

    def localtime(self, *_args: object) -> datetime:
        with self._lock:
            return self.now

    def monotonic(self) -> float:
        with self._lock:
            return self.now.timestamp()

    def sleep(self, seconds: float) -> None:
        with self._lock:
            self.now += timedelta(seconds=seconds)


class _InlineExecutor:
    """
    Runs each request at once in the caller's thread, so a request is sent before
    the fake clock moves on.
    """

    def __init__(self, **_kwargs: object) -> None:
        pass

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_args: object) -> None:
        pass

    def submit(self, fn: Callable[..., None], *args: object) -> None:
        fn(*args)


class _SentRequest(NamedTuple):
    sent_at: datetime
    symbols: list[str]


def _run_realtime_command(
    start: datetime, get: Callable[..., Mock] | None = None
) -> list[_SentRequest]:
    clock = _FakeClock(start)
    sent: list[_SentRequest] = []
    prefix = ThirdPartyApi.realtime["stock"]

    def record_request(url: str, **kwargs: object) -> Mock:
        sent.append(_SentRequest(clock.now, url.removeprefix(prefix).split("|")))
        if get is not None:
            return get(url, **kwargs)
        return make_realtime_response([])

    with (
        patch("django.utils.timezone.localtime", clock.localtime),
        patch("main.market.services.realtime_quotes.monotonic", clock.monotonic),
        patch("main.market.services.realtime_quotes.sleep", clock.sleep),
        patch(
            "main.market.services.realtime_quotes.ThreadPoolExecutor", _InlineExecutor
        ),
        patch("requests.get", side_effect=record_request),
        patch("main.market.services.realtime_quotes.IntradayPricesCacheManager"),
    ):
        fetch_and_store_realtime_quotes()
    return sent


@pytest.mark.django_db(transaction=True)
class TestFetchAndStoreRealtimeQuotes:
    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        for security_id in ("2330", "2317", "2454"):
            Security.objects.create(id=security_id, name=security_id, market="tse")

    @pytest.mark.scenario("MKT-R1.1")
    def test_fetches_until_14_00_and_ends(self) -> None:
        sent = _run_realtime_command(taipei_time(_TRADING_DATE, 13, 59))

        close = taipei_time(_TRADING_DATE, 14)
        assert all(request.sent_at < close for request in sent)
        assert sent[-1].sent_at >= close - timedelta(
            seconds=_REALTIME_REQUEST_INTERVAL_SECONDS
        )

    @pytest.mark.scenario("MKT-R1.2")
    @patch("main.market.services.realtime_quotes._REALTIME_STOCKS_PER_BATCH", 2)
    def test_next_round_follows_at_the_same_interval(self) -> None:
        sent = _run_realtime_command(taipei_time(_TRADING_DATE, 13, 59, 50))

        # Three stocks in batches of 2, each with the two indexes: two requests a
        # round.
        assert [len(request.symbols) for request in sent[:3]] == [4, 3, 4]
        assert sent[2].symbols == sent[0].symbols
        gaps = [
            (later.sent_at - earlier.sent_at).total_seconds()
            for earlier, later in pairwise(sent)
        ]
        assert gaps == pytest.approx([_REALTIME_REQUEST_INTERVAL_SECONDS] * len(gaps))

    @patch("main.market.services.realtime_quotes.logger")
    def test_logs_failed_requests_and_keeps_going(self, mock_logger: Mock) -> None:
        errors = iter([ReadTimeout(), ConnectTimeout(), requests.HTTPError("503")])

        def fail_first_requests(url: str, **_kwargs: object) -> Mock:
            error = next(errors, None)
            if isinstance(error, requests.HTTPError):
                response = make_realtime_response([])
                response.raise_for_status.side_effect = error
                return response
            if error is not None:
                raise error
            return make_realtime_response([])

        sent = _run_realtime_command(
            taipei_time(_TRADING_DATE, 13, 59, 50), fail_first_requests
        )

        assert len(sent) == 5
        assert mock_logger.warning.call_count == 2
        mock_logger.exception.assert_called_once()
        round_logs = sorted(
            call.args
            for call in mock_logger.info.call_args_list
            if call.args[0].startswith("Realtime round")
        )
        # The three stocks and two indexes make one request a round. Each log gives
        # the round, when it started, its requests, the seconds they took to send,
        # the slowest response, its connect timeouts, read timeouts, and other
        # failures, and the most requests in flight.
        assert [log[1:4] + log[6:] for log in round_logs[:4]] == [
            (1, "13:59:50", 1, 0, 1, 0, 1),
            (2, "13:59:52", 1, 1, 0, 0, 1),
            (3, "13:59:54", 1, 0, 0, 1, 1),
            (4, "13:59:56", 1, 0, 0, 0, 1),
        ]


@pytest.mark.django_db
class TestRealtimeQuoteFetcherStore:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    @pytest.mark.scenario("MKT-R2.3")
    def test_only_bid_takes_upper_limit(self, security: Security) -> None:
        _fetch_at(
            10, 0, [_make_realtime_quote("2330", y="100", b="109.5", u="110", w="90")]
        )

        info = Security.objects.get(pk=security.pk)
        assert (info.price, info.fluct_price) == (110.0, 10.0)

    @pytest.mark.scenario("MKT-R2.4")
    def test_no_deal_bid_or_ask_takes_yesterday_price(self, security: Security) -> None:
        _fetch_at(10, 0, [_make_realtime_quote("2330", y="100", u="110", w="90")])

        info = Security.objects.get(pk=security.pk)
        assert (info.price, info.fluct_price) == (100.0, 0.0)

    @pytest.mark.scenario("MKT-R3.1")
    def test_quantity_is_lots_times_1000(self, security: Security) -> None:
        _fetch_at(10, 0, [_make_realtime_quote("2330", v="25000", y="100", z="102.5")])

        assert Security.objects.get(pk=security.pk).quantity == 25_000_000

    @pytest.mark.scenario("MKT-R4.1")
    def test_closed_day_keeps_price_and_writes_no_close(
        self, security: Security
    ) -> None:
        Security.objects.filter(pk=security.pk).update(
            quote_date=_TRADING_DATE - timedelta(days=1),
            quantity=0,
            price=102.5,
            fluct_price=2.5,
        )
        quote = _make_realtime_quote("2330", d="20231130", y="100", z="105")

        _fetch_at(10, 0, [quote])
        with _received_at(15, 0):
            update_securities_history()

        assert Security.objects.get(pk=security.pk).price == 102.5
        assert not StockPricePerMinute.objects.exists()
        assert not History.objects.filter(date=_TRADING_DATE).exists()

    @pytest.mark.scenario("MKT-R5.1")
    def test_index_fetched_at_minute_adds_point(self) -> None:
        _fetch_at(
            10, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")], second=10
        )

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(90, 15000.0)]

    @pytest.mark.scenario("MKT-R5.2")
    def test_index_fetched_after_close_updates_closing_point(self) -> None:
        """
        Each fetch after 13:30 updates the 13:30 point, so the point holds the
        close once any fetch after TWSE publishes it succeeds.
        """
        _fetch_at(13, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")])
        _fetch_at(13, 45, [_make_realtime_quote("t00", z="15020.0", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(270, 15020.0)]

    @pytest.mark.scenario("MKT-R5.3")
    def test_index_without_value_keeps_closing_point(self) -> None:
        """
        A fetch without the index must not overwrite the close with yesterday's
        index, which the stock fallback of MKT-R2 would pick.
        """
        _fetch_at(13, 45, [_make_realtime_quote("t00", z="15020.0", y="14950.0")])

        _fetch_at(13, 59, [_make_realtime_quote("t00", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(270, 15020.0)]

    @pytest.mark.scenario("MKT-R6.2")
    def test_stock_price_fetched_after_close_updates_closing_point(
        self, security: Security
    ) -> None:
        """
        A failed fetch after 13:30 must not leave the 13:30 point at a price from
        before the close, so every later fetch updates it.
        """
        StockPricePerMinute.objects.create(
            security=security,
            date=_TRADING_DATE,
            number=270,
            price=1000.0,
            fluct_price=0.0,
        )
        points = StockPricePerMinute.objects.filter(security=security).values_list(
            "number", "price"
        )

        _fetch_at(13, 45, [_make_realtime_quote("2330", z="1003.0", y="1000.0")])

        assert list(points.all()) == [(270, 1003.0)]

        _fetch_at(13, 59, [_make_realtime_quote("2330", z="1005.0", y="1000.0")])

        assert list(points.all()) == [(270, 1005.0)]


class TestGetMinutesAfterOpening:
    @pytest.mark.parametrize(
        ("fetched_at", "expected"),
        [
            (time(8, 59, 29), None),
            (time(8, 59, 30), 0),
            (time(9, 0), 0),
            (time(10, 30, 29, 999999), 90),
            (time(10, 30, 30), 91),
            (time(13, 29, 29), 269),
            (time(13, 29, 30), 270),
            (time(13, 45), 270),
            (time(13, 59, 59), 270),
        ],
    )
    def test_rounds_to_the_nearest_minute(
        self, fetched_at: time, expected: int | None
    ) -> None:
        moment = datetime.combine(date(2023, 12, 1), fetched_at, tzinfo=TAIPEI)

        assert _get_minutes_after_opening(moment) == expected


class TestGetIntradayFiveMinuteSlot:
    @pytest.mark.parametrize(
        ("fetched_at", "expected"),
        [
            (time(8, 30), None),
            (time(8, 59, 29), None),
            (time(9, 0), 0),
            (time(9, 0, 30), 5),
            (time(9, 3), 5),
            (time(10, 5, 29), 65),
            (time(10, 5, 30), 70),
            (time(13, 25), 265),
            (time(13, 29), 270),
            (time(13, 30), 270),
            (time(13, 59, 59), 270),
        ],
    )
    def test_get_intraday_five_minute_slot(
        self, fetched_at: time, expected: int | None
    ) -> None:
        moment = datetime.combine(date(2023, 12, 1), fetched_at, tzinfo=TAIPEI)

        assert _get_intraday_five_minute_slot(moment) == expected


@pytest.mark.django_db
class TestBulkStoreSecurityPricePerMinute:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    @patch("main.market.cache.IntradayPricesCacheManager.delete_many")
    def test_bulk_store_security_price_per_minute_upserts_same_day_and_invalidates_cache(
        self, mock_delete_cache: Mock, security: Security
    ) -> None:
        test_date = date(2023, 12, 1)

        _bulk_store_security_price_per_minute(
            [
                StockPricePerMinute(
                    security_id=security.pk,
                    date=test_date,
                    number=90,
                    price=600.0,
                    fluct_price=5.0,
                )
            ]
        )

        record = StockPricePerMinute.objects.get(
            security=security, date=test_date, number=90
        )
        assert record.price == 600.0
        assert record.fluct_price == 5.0

        _bulk_store_security_price_per_minute(
            [
                StockPricePerMinute(
                    security_id=security.pk,
                    date=test_date,
                    number=90,
                    price=605.0,
                    fluct_price=10.0,
                )
            ]
        )

        record.refresh_from_db()
        assert record.price == 605.0
        assert record.fluct_price == 10.0
        assert StockPricePerMinute.objects.count() == 1
        assert mock_delete_cache.call_count == 2
        mock_delete_cache.assert_called_with([security.pk])

    @pytest.mark.scenario("MKT-R7.1")
    @patch("main.market.cache.IntradayPricesCacheManager.delete_many")
    def test_bulk_store_security_price_per_minute_deletes_stale_date_and_cache(
        self, mock_delete_cache: Mock, security: Security
    ) -> None:
        previous_date = date(2023, 11, 30)
        trading_date = date(2023, 12, 1)
        StockPricePerMinute.objects.create(
            security=security,
            date=previous_date,
            number=90,
            price=590.0,
            fluct_price=3.0,
        )

        _bulk_store_security_price_per_minute(
            [
                StockPricePerMinute(
                    security_id=security.pk,
                    date=trading_date,
                    number=90,
                    price=600.0,
                    fluct_price=5.0,
                )
            ]
        )

        assert not StockPricePerMinute.objects.filter(date=previous_date).exists()
        record = StockPricePerMinute.objects.get(
            security=security, date=trading_date, number=90
        )
        assert record.price == 600.0
        mock_delete_cache.assert_called_once_with([security.pk])

    @pytest.mark.scenario("MKT-R7.1")
    @patch("main.market.cache.IntradayPricesCacheManager.delete_many")
    def test_bulk_store_security_price_per_minute_deletes_stale_dates_in_bulk(
        self, mock_delete_cache: Mock
    ) -> None:
        previous_date = date(2023, 11, 30)
        trading_date = date(2023, 12, 1)
        securities = [
            Security.objects.create(
                id="2330", name="台積電", market=Market.TSE, business="半導體"
            ),
            Security.objects.create(
                id="2317", name="鴻海", market=Market.TSE, business="電子"
            ),
        ]
        for security in securities:
            StockPricePerMinute.objects.create(
                security=security,
                date=previous_date,
                number=90,
                price=100.0,
                fluct_price=1.0,
            )

        _bulk_store_security_price_per_minute(
            [
                StockPricePerMinute(
                    security_id=security.pk,
                    date=trading_date,
                    number=90,
                    price=200.0,
                    fluct_price=2.0,
                )
                for security in securities
            ]
        )

        assert StockPricePerMinute.objects.filter(date=previous_date).count() == 0
        assert StockPricePerMinute.objects.filter(date=trading_date).count() == 2
        mock_delete_cache.assert_called_once()
        assert set(mock_delete_cache.call_args[0][0]) == {
            security.pk for security in securities
        }

    @patch("main.market.cache.IntradayPricesCacheManager.delete_many")
    def test_bulk_store_security_price_per_minute_skips_empty_batch(
        self, mock_delete_cache: Mock
    ) -> None:
        _bulk_store_security_price_per_minute([])

        mock_delete_cache.assert_not_called()

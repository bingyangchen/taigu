from collections.abc import Callable
from contextlib import AbstractContextManager
from datetime import date, datetime, time, timedelta
from time import time_ns
from typing import Any
from unittest.mock import Mock, patch

import pytest
import requests
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone
from requests import ConnectTimeout, JSONDecodeError, ReadTimeout

from main.market import Frequency, Market, ThirdPartyApi
from main.market.models import (
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    MaterialFact,
    Security,
    StockPricePerMinute,
)
from main.market.services import (
    _bulk_store_stock_price_per_minute,
    _get_intraday_five_minute_slot,
    _get_minutes_after_opening,
    _store_market_index_per_minute,
    backfill_all_stocks_history,
    correct_market_indices_history,
    fetch_and_store_realtime_stock_info,
    roc_date_string_to_date,
    update_all_stocks_history,
    update_market_indices_history,
    update_material_facts,
)
from main.market.tests.helpers import (
    TAIPEI,
    call_view,
    fetch_realtime_at,
    make_realtime_quote,
    received_at,
    taipei_time,
)
from main.stock_memo.views import list_company_info


@pytest.mark.django_db
class TestFetchAndStoreRealtimeStockInfo:
    @pytest.fixture
    def mock_securities(self) -> list[Security]:
        securities = []
        for i, market in enumerate([Market.TSE, Market.OTC]):
            security = Security.objects.create(
                id=f"123{i}",
                name=f"Test Company {i}",
                market=market,
                business="Test business",
            )
            securities.append(security)
        return securities

    @pytest.fixture
    def mock_json_response(self) -> dict[str, Any]:
        return {
            "msgArray": [
                {
                    "c": "1234",
                    "d": "20231201",
                    "v": "1000",
                    "y": "100.0",
                    "z": "102.5",
                    "a": "104.0_104.5",
                    "b": "101.5_102.0",
                    "u": "110.0",
                    "w": "90.0",
                },
                {
                    "c": "t00",
                    "d": "20231201",
                    "v": "5000",
                    "y": "15000.0",
                    "z": "15050.0",
                    "a": "15055.0",
                    "b": "15045.0",
                    "u": "16500.0",
                    "w": "13500.0",
                },
            ]
        }

    @pytest.mark.scenario("MKT-R2.1")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.bulk_update")
    @patch("main.market.services.Security.objects.filter")
    @patch("main.market.services.logger")
    def test_fetch_and_store_realtime_stock_info_success(
        self,
        mock_logger: Mock,
        mock_filter: Mock,
        mock_bulk_update: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
        mock_securities: list[Security],
        mock_json_response: dict[str, Any],
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "market": Market.TSE}
        ]

        mock_response = Mock()
        mock_response.json.return_value = mock_json_response
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 12, 1),
            ),
            patch("main.market.services._get_minutes_after_opening", return_value=90),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=90
            ),
        ):
            fetch_and_store_realtime_stock_info()

        mock_logger.info.assert_any_call(
            "Start fetching realtime sotck info. Batch size: %d", 145
        )
        mock_logger.info.assert_any_call("All realtime stock info updated!")

        mock_store_market.assert_called_once_with(
            market_id=Market.TSE,
            date_=date(2023, 12, 1),
            minutes_after_opening=90,
            price=15050.0,
            fluct_price=50.0,
        )
        mock_bulk_update.assert_called_once()
        mock_store_stock_price.assert_called_once()
        stock_price_batch = mock_store_stock_price.call_args[0][0]
        assert len(stock_price_batch) == 1
        assert stock_price_batch[0].security_id == "1234"
        assert stock_price_batch[0].number == 90
        assert stock_price_batch[0].price == 102.5

    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.bulk_update")
    @patch("main.market.services.Security.objects.filter")
    def test_fetch_passes_empty_stock_price_batch_when_intraday_slot_is_none(
        self,
        mock_filter: Mock,
        mock_bulk_update: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
        mock_json_response: dict[str, Any],
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "market": Market.TSE}
        ]
        mock_response = Mock()
        mock_response.json.return_value = mock_json_response
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 12, 1),
            ),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=None
            ),
        ):
            fetch_and_store_realtime_stock_info()

        mock_bulk_update.assert_called_once()
        mock_store_stock_price.assert_called_once()
        assert mock_store_stock_price.call_args[0][0] == []

    @pytest.mark.scenario("MKT-R2.2")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.bulk_update")
    @patch("main.market.services.Security.objects.filter")
    def test_fetch_stores_stock_price_from_bid_ask_without_deal_price(
        self,
        mock_filter: Mock,
        mock_bulk_update: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "market": Market.TSE}
        ]
        mock_response = Mock()
        mock_response.json.return_value = {
            "msgArray": [
                {
                    "c": "1234",
                    "d": "20231201",
                    "v": "1000",
                    "y": "100.0",
                    "a": "0.0000_103.0_103.5",
                    "b": "0.0000_101.5_102.0",
                    "u": "110.0",
                    "w": "90.0",
                }
            ]
        }
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 12, 1),
            ),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=90
            ),
        ):
            fetch_and_store_realtime_stock_info()

        stock_price_batch = mock_store_stock_price.call_args[0][0]
        assert len(stock_price_batch) == 1
        assert stock_price_batch[0].security_id == "1234"
        assert stock_price_batch[0].number == 90
        assert stock_price_batch[0].price == 102.5
        assert stock_price_batch[0].fluct_price == 2.5

    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.bulk_update")
    @patch("main.market.services.Security.objects.filter")
    def test_fetch_uses_lower_price_bound_when_ask_has_zero_placeholder(
        self,
        mock_filter: Mock,
        mock_bulk_update: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "5274", "market": Market.OTC}
        ]
        mock_response = Mock()
        mock_response.json.return_value = {
            "msgArray": [
                {
                    "c": "5274",
                    "d": "20231119",
                    "v": "262",
                    "y": "9700.0",
                    "z": "-",
                    "a": "0.0000_8730.0000_8740.0000_",
                    "b": "-",
                    "u": "10670.0",
                    "w": "8730.0",
                }
            ]
        }
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 11, 19),
            ),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=90
            ),
        ):
            fetch_and_store_realtime_stock_info()

        stock_price_batch = mock_store_stock_price.call_args[0][0]
        assert len(stock_price_batch) == 1
        assert stock_price_batch[0].security_id == "5274"
        assert stock_price_batch[0].price == 8730.0
        assert stock_price_batch[0].fluct_price == -970.0

    @pytest.mark.scenario("MKT-R2.5")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.bulk_update")
    @patch("main.market.services.Security.objects.filter")
    def test_fetch_skips_stock_price_when_price_unavailable(
        self,
        mock_filter: Mock,
        mock_bulk_update: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "market": Market.TSE}
        ]
        mock_response = Mock()
        mock_response.json.return_value = {
            "msgArray": [
                {
                    "c": "1234",
                    "d": "20231201",
                    "v": "-",
                    "y": "-",
                    "z": "-",
                    "a": "-",
                    "b": "-",
                    "u": "-",
                    "w": "-",
                }
            ]
        }
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 12, 1),
            ),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=90
            ),
        ):
            fetch_and_store_realtime_stock_info()

        mock_bulk_update.assert_called_once_with(
            [], ["quote_date", "quantity", "close_price", "fluct_price"]
        )
        assert mock_store_stock_price.call_args[0][0] == []

    @pytest.mark.scenario("MKT-R4.1")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.bulk_update")
    @patch("main.market.services.Security.objects.filter")
    def test_fetch_skips_stock_price_when_date_not_today(
        self,
        mock_filter: Mock,
        mock_bulk_update: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "market": Market.TSE}
        ]
        mock_response = Mock()
        mock_response.json.return_value = {
            "msgArray": [
                {
                    "c": "1234",
                    "d": "20231130",
                    "v": "1000",
                    "y": "100.0",
                    "z": "102.5",
                    "a": "103.0_103.5",
                    "b": "101.5_102.0",
                    "u": "110.0",
                    "w": "90.0",
                }
            ]
        }
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 12, 1),
            ),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=90
            ),
        ):
            fetch_and_store_realtime_stock_info()

        mock_bulk_update.assert_called_once_with(
            [], ["quote_date", "quantity", "close_price", "fluct_price"]
        )
        assert mock_store_stock_price.call_args[0][0] == []

    @pytest.mark.django_db(transaction=True)
    @pytest.mark.scenario("MKT-R2.1")
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Security.objects.filter")
    def test_fetch_persists_stock_price_per_minute(
        self,
        mock_filter: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_delete_cache: Mock,
    ) -> None:
        security = Security.objects.create(
            id="1234", name="Test Company", market=Market.TSE, business="Test business"
        )
        mock_filter.return_value.values.return_value = [
            {"pk": security.pk, "market": Market.TSE}
        ]
        mock_response = Mock()
        mock_response.json.return_value = {
            "msgArray": [
                {
                    "c": security.pk,
                    "d": "20231201",
                    "v": "1000",
                    "y": "100.0",
                    "z": "102.5",
                    "a": "104.0_104.5",
                    "b": "101.5_102.0",
                    "u": "110.0",
                    "w": "90.0",
                }
            ]
        }
        mock_get.return_value = mock_response

        with (
            patch(
                "main.market.services.timezone.localdate",
                return_value=date(2023, 12, 1),
            ),
            patch(
                "main.market.services._get_intraday_five_minute_slot", return_value=90
            ),
        ):
            fetch_and_store_realtime_stock_info()

        record = StockPricePerMinute.objects.get(
            security=security, date=date(2023, 12, 1), number=90
        )
        assert record.price == 102.5
        assert record.fluct_price == 2.5
        mock_delete_cache.assert_called_once_with([security.pk])

    @patch("main.market.services.requests.get")
    @patch("main.market.services.Security.objects.filter")
    @patch("main.market.services.logger")
    def test_fetch_and_store_realtime_stock_info_error_handling(
        self, mock_logger: Mock, mock_filter: Mock, mock_get: Mock
    ) -> None:
        mock_filter.return_value.values.return_value = []

        errors = [ReadTimeout(), ConnectTimeout(), JSONDecodeError("msg", "doc", 0)]

        for error in errors:
            if isinstance(error, JSONDecodeError):
                mock_response = Mock()
                mock_response.json.side_effect = error
                mock_get.return_value = mock_response
            else:
                mock_get.side_effect = error

            fetch_and_store_realtime_stock_info()

            assert mock_logger.warning.called or mock_logger.error.called

    @patch("main.market.services.requests.get")
    @patch("main.market.services.Security.objects.filter")
    @patch("main.market.services.logger")
    def test_fetch_and_store_realtime_stock_info_invalid_row_data(
        self, mock_logger: Mock, mock_filter: Mock, mock_get: Mock
    ) -> None:
        mock_filter.return_value.values.return_value = []

        invalid_response = {
            "msgArray": [
                {"c": "1234", "d": "invalid_date"}  # Invalid date format
            ]
        }

        mock_response = Mock()
        mock_response.json.return_value = invalid_response
        mock_get.return_value = mock_response

        fetch_and_store_realtime_stock_info()

        assert mock_logger.error.called


@pytest.mark.django_db
class TestStoreMarketIndexPerMinute:
    @pytest.mark.parametrize("market_id", [Market.TSE, Market.OTC])
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete")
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

    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete")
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


def _fetch_at(hour: int, minute: int, quotes: list[dict]) -> None:
    fetch_realtime_at(taipei_time(_TRADING_DATE, hour, minute), quotes)


@pytest.mark.django_db(transaction=True)
class TestFetchAndStoreRealtimeStockInfoInDatabase:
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
        assert (info.close_price, info.fluct_price) == (110.0, 10.0)

    @pytest.mark.scenario("MKT-R2.4")
    def test_no_deal_bid_or_ask_takes_yesterday_price(self, security: Security) -> None:
        _fetch_at(10, 0, [_make_realtime_quote("2330", y="100", u="110", w="90")])

        info = Security.objects.get(pk=security.pk)
        assert (info.close_price, info.fluct_price) == (100.0, 0.0)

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
            close_price=102.5,
            fluct_price=2.5,
        )
        quote = _make_realtime_quote("2330", d="20231130", y="100", z="105")

        _fetch_at(10, 0, [quote])
        with _received_at(15, 0):
            update_all_stocks_history()

        assert Security.objects.get(pk=security.pk).close_price == 102.5
        assert not StockPricePerMinute.objects.exists()
        assert not History.objects.filter(date=_TRADING_DATE).exists()

    @pytest.mark.scenario("MKT-R5.1")
    def test_index_fetched_at_minute_adds_point(self) -> None:
        _fetch_at(10, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(90, 15000.0)]

    @pytest.mark.scenario("MKT-R5.2")
    def test_index_fetched_after_close_updates_closing_point(self) -> None:
        """Each fetch after 13:30 updates the 13:30 point, so the point holds the
        close once any fetch after TWSE publishes it succeeds."""
        _fetch_at(13, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")])
        _fetch_at(13, 45, [_make_realtime_quote("t00", z="15020.0", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=Market.TSE).values_list(
                "number", "price"
            )
        ) == [(270, 15020.0)]

    @pytest.mark.scenario("MKT-R5.3")
    def test_index_without_value_keeps_closing_point(self) -> None:
        """A fetch without the index must not overwrite the close with yesterday's
        index, which the stock fallback of MKT-R2 would pick."""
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
        """A failed fetch after 13:30 must not leave the 13:30 point at a price from
        before the close, so every later fetch updates it."""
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
        ("hour", "minute", "expected"),
        [
            (8, 59, None),
            (9, 0, 0),
            (10, 30, 90),
            (13, 30, 270),
            (13, 45, 270),
            (13, 59, 270),
        ],
    )
    def test_get_minutes_after_opening(
        self, hour: int, minute: int, expected: int | None
    ) -> None:
        now = datetime(2023, 12, 1, hour, minute, tzinfo=TAIPEI)
        assert _get_minutes_after_opening(now) == expected


class TestGetIntradayFiveMinuteSlot:
    @pytest.mark.scenario("MKT-R6.1")
    @pytest.mark.parametrize(
        ("hour", "minute", "expected"),
        [
            (8, 30, None),
            (8, 59, None),
            (9, 0, 0),
            (9, 3, 5),
            (10, 30, 90),
            (13, 25, 265),
            (13, 29, 270),
            (13, 30, 270),
            (13, 45, 270),
            (13, 59, 270),
        ],
    )
    def test_get_intraday_five_minute_slot(
        self, hour: int, minute: int, expected: int | None
    ) -> None:
        now = datetime(2023, 12, 1, hour, minute, tzinfo=TAIPEI)
        assert _get_intraday_five_minute_slot(now) == expected


@pytest.mark.django_db
class TestBulkStoreStockPricePerMinute:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    @pytest.mark.scenario("MKT-R6.1")
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_upserts_same_day_and_invalidates_cache(
        self, mock_delete_cache: Mock, security: Security
    ) -> None:
        test_date = date(2023, 12, 1)
        _bulk_store_stock_price_per_minute(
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

        _bulk_store_stock_price_per_minute(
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
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_deletes_stale_date_and_cache(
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

        _bulk_store_stock_price_per_minute(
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
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_deletes_stale_dates_in_bulk(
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

        _bulk_store_stock_price_per_minute(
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

    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_skips_empty_batch(
        self, mock_delete_cache: Mock
    ) -> None:
        _bulk_store_stock_price_per_minute([])
        mock_delete_cache.assert_not_called()


@pytest.mark.django_db
class TestUpdateAllStocksHistory:
    @pytest.mark.scenario("MKT-R8.1")
    @patch("main.market.services.timezone.localdate", return_value=_TRADING_DATE)
    def test_writes_closes_and_closing_index_from_last_point(
        self, _mock_localdate: Mock
    ) -> None:
        security = Security.objects.create(
            id="2330",
            market=Market.TSE,
            quote_date=_TRADING_DATE,
            quantity=25_000_000,
            close_price=1000.0,
            fluct_price=0.0,
        )
        for number, price in ((0, 14900.0), (270, 15000.0)):
            MarketIndexPerMinute.objects.create(
                market=Market.TSE,
                date=_TRADING_DATE,
                number=number,
                price=price,
                fluct_price=0.0,
            )

        update_all_stocks_history()

        assert list(
            History.objects.filter(security=security).values_list(
                "date", "close_price", "quantity"
            )
        ) == [(_TRADING_DATE, 1000.0, 25_000_000)]
        assert list(
            MarketIndexHistory.objects.filter(market=Market.TSE).values_list(
                "date", "close_price"
            )
        ) == [(_TRADING_DATE, 15000.0)]

    def test_update_market_indices_history(self) -> None:
        """Today's closes share one revision taken from the write time, so it keeps
        growing after a database restore and a client that synced up to an earlier
        revision receives them."""
        today = date.today()
        MarketIndexPerMinute.objects.create(
            market=Market.TSE, date=today, number=270, price=15000.0, fluct_price=50.0
        )
        MarketIndexPerMinute.objects.create(
            market=Market.OTC, date=today, number=270, price=220.0, fluct_price=1.5
        )

        MarketIndexHistory.objects.create(
            market=Market.TSE,
            date=today - timedelta(days=1),
            close_price=14950.0,
            revision=3,
        )
        microseconds_before_write = time_ns() // 1_000

        update_market_indices_history()

        rows = sorted(
            MarketIndexHistory.objects.filter(date=today).values_list(
                "market", "close_price", "revision"
            )
        )
        [(_, _, otc_revision), (_, _, tse_revision)] = rows
        assert [row[:2] for row in rows] == [(Market.OTC, 220.0), (Market.TSE, 15000.0)]
        assert otc_revision == tse_revision >= microseconds_before_write

    def test_update_market_indices_history_after_the_clock_moves_back(self) -> None:
        """A revision above the write time, left by a clock that moved back, still
        gets a larger one, so a client that synced up to it receives the closes."""
        today = date.today()
        MarketIndexPerMinute.objects.create(
            market=Market.TSE, date=today, number=270, price=15000.0, fluct_price=50.0
        )
        MarketIndexPerMinute.objects.create(
            market=Market.OTC, date=today, number=270, price=220.0, fluct_price=1.5
        )

        MarketIndexHistory.objects.create(
            market=Market.TSE,
            date=today - timedelta(days=1),
            close_price=14950.0,
            revision=10**17,
        )

        update_market_indices_history()

        assert set(
            MarketIndexHistory.objects.filter(date=today).values_list(
                "revision", flat=True
            )
        ) == {10**17 + 1}

    @patch("main.market.services.timezone.localdate", return_value=_TRADING_DATE)
    def test_writes_closes_of_securities_quoted_today_only(
        self, _mock_localdate: Mock
    ) -> None:
        """A security whose latest quote is from an earlier day, or that has no
        quote, did not trade today, so it gets no close for today."""
        Security.objects.create(
            id="2330",
            market=Market.TSE,
            quote_date=_TRADING_DATE,
            quantity=1000,
            close_price=1000.0,
            fluct_price=5.0,
        )
        Security.objects.create(
            id="2888",
            market=Market.TSE,
            is_delisted=True,
            quote_date=_TRADING_DATE - timedelta(days=1),
            quantity=1000,
            close_price=11.8,
            fluct_price=0.1,
        )
        Security.objects.create(id="00993B", market=Market.OTC)

        update_all_stocks_history()

        assert list(History.objects.values_list("security_id", "date")) == [
            ("2330", _TRADING_DATE)
        ]

    @pytest.mark.scenario("MKT-R9.1")
    @patch("main.market.services.timezone.localdate", return_value=date(2026, 10, 21))
    def test_deletes_closes_older_than_365_days(self, _mock_localdate: Mock) -> None:
        security = Security.objects.create(id="2330", market=Market.TSE)
        for day in (date(2025, 10, 20), date(2025, 10, 21)):
            History.objects.create(
                security=security,
                frequency=Frequency.DAILY,
                date=day,
                quantity=0,
                close_price=900.0,
            )
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2025, 9, 16), close_price=15000.0, revision=1
        )

        update_all_stocks_history()

        assert list(
            History.objects.filter(security=security).values_list("date", flat=True)
        ) == [date(2025, 10, 21)]
        assert MarketIndexHistory.objects.filter(
            market=Market.TSE, date=date(2025, 9, 16)
        ).exists()


def _make_json_response(payload: dict) -> Mock:
    response = Mock()
    response.json.return_value = payload
    return response


def _make_otc_quotes_response(rows: list[list[str]]) -> Mock:
    return _make_json_response(
        {
            "stat": "ok",
            "tables": [{"fields": ["代號", "名稱", "收盤", "成交股數"], "data": rows}],
        }
    )


_TWSE_CLOSED_RESPONSE = {"stat": "很抱歉，沒有符合條件的資料!"}


@pytest.mark.django_db
@patch("main.market.services.sleep")
@patch("main.market.services.timezone.localdate", return_value=date(2026, 10, 21))
@patch("main.market.services._HISTORY_RETENTION", timedelta(days=2))
class TestBackfillAllStocksHistory:
    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        Security.objects.create(id="2330", market=Market.TSE)
        Security.objects.create(id="2317", market=Market.TSE)
        Security.objects.create(id="6488", market=Market.OTC)

    @patch("main.market.services.requests.get")
    def test_fills_in_missing_closes(
        self, mock_get: Mock, _mock_localdate: Mock, mock_sleep: Mock
    ) -> None:
        """Only the missing closes are fetched, so a rerun is cheap and never
        replaces a close the daily cron job stored."""
        History.objects.create(
            security_id="2330",
            frequency=Frequency.DAILY,
            date=date(2026, 10, 19),
            quantity=1,
            close_price=1.0,
        )
        date_to_response = {
            "20261020": _make_json_response(
                {
                    "stat": "OK",
                    "tables": [
                        {"fields": ["指數", "收盤指數"], "data": [["加權", "23,000"]]},
                        {
                            "fields": ["證券代號", "證券名稱", "成交股數", "收盤價"],
                            "data": [
                                ["2330", "台積電", "26,130,506", "1,440.00"],
                                ["2317", "鴻海", "0", "--"],
                                ["0050", "元大台灣50", "68,386", "62.35"],
                            ],
                        },
                    ],
                }
            ),
            "2026/10/19": _make_otc_quotes_response([]),
            "2026/10/20": _make_otc_quotes_response(
                [["6488 ", "環球晶", "376.00", "1,761,566"]]
            ),
        }
        mock_get.side_effect = lambda _url, params, timeout: date_to_response[
            params["date"]
        ]

        assert backfill_all_stocks_history() == []

        assert sorted(
            History.objects.values_list(
                "security_id", "date", "quantity", "close_price"
            )
        ) == [
            ("2330", date(2026, 10, 19), 1, 1.0),
            ("2330", date(2026, 10, 20), 26130506, 1440.0),
            ("6488", date(2026, 10, 20), 1761566, 376.0),
        ]
        assert mock_get.call_count == 3
        assert mock_sleep.call_count == 3

    @patch("main.market.services.requests.get")
    def test_treats_a_date_twse_has_no_data_for_as_closed(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        mock_get.side_effect = [
            _make_json_response(_TWSE_CLOSED_RESPONSE),
            _make_otc_quotes_response([]),
        ] * 2

        assert backfill_all_stocks_history() == []

        assert not History.objects.exists()

    @patch("main.market.services.requests.get")
    def test_reports_failed_requests_and_keeps_going(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """A rerun fills in what failed, so one failed request must not stop the
        rest of the year from being fetched."""
        not_json = Mock()
        not_json.json.side_effect = JSONDecodeError("Expecting value", "", 0)
        otc_quotes = _make_otc_quotes_response([["6488", "環球晶", "376.00", "1,000"]])
        mock_get.side_effect = [ReadTimeout(), otc_quotes, not_json, otc_quotes]

        assert backfill_all_stocks_history() == [
            (Market.TSE, date(2026, 10, 19)),
            (Market.TSE, date(2026, 10, 20)),
        ]

        assert sorted(History.objects.values_list("security_id", "date")) == [
            ("6488", date(2026, 10, 19)),
            ("6488", date(2026, 10, 20)),
        ]

    @pytest.mark.parametrize(
        "payload",
        [
            {"stat": "OK", "tables": [{"fields": ["指數"], "data": [["加權"]]}]},
            {"stat": "查詢日期大於今日，請重新查詢!"},
        ],
    )
    @patch("main.market.services.requests.get")
    def test_stops_at_a_response_in_an_unknown_format(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock, payload: dict
    ) -> None:
        """A rerun cannot fix a changed format, so the backfill stops instead of
        logging the same failure for every date."""
        mock_get.return_value = _make_json_response(payload)

        with pytest.raises(ValueError, match="Unexpected response|No table"):
            backfill_all_stocks_history()


def _make_tse_quotes_response(rows: list[list[str]]) -> Mock:
    return _make_json_response(
        {
            "stat": "OK",
            "tables": [
                {"fields": ["證券代號", "證券名稱", "成交股數", "收盤價"], "data": rows}
            ],
        }
    )


_6589_ON_TSE = ["6589", "台康生技", "1,000", "60.00"]
_6589_ON_OTC = ["6589", "台康生技", "55.00", "2,000"]
_2330_ON_TSE = ["2330", "台積電", "3,000", "1,000.00"]


@pytest.mark.django_db
@patch("main.market.services.sleep")
@patch("main.market.services.timezone.localdate", return_value=date(2026, 10, 21))
@patch("main.market.services._HISTORY_RETENTION", timedelta(days=2))
class TestBackfillSecuritiesHistory:
    """6589 moved from the OTC market to the listed market on 2026-10-20."""

    @pytest.fixture(autouse=True)
    def securities(self) -> None:
        Security.objects.create(id="6589", market=Market.TSE)
        Security.objects.create(id="2330", market=Market.TSE)

    @staticmethod
    def _serve(
        responses: dict[tuple[str, str], Mock | Exception],
    ) -> Callable[..., Mock]:
        """Serve each (market, date) its response, and a closed day otherwise."""

        def get(url: str, params: dict, timeout: int) -> Mock:
            market = next(
                market
                for market, market_url in ThirdPartyApi.daily_quotes_by_date.items()
                if market_url == url
            )
            response = responses.get((market, params["date"]))
            if isinstance(response, Exception):
                raise response
            if response is not None:
                return response
            if market == Market.TSE:
                return _make_json_response(_TWSE_CLOSED_RESPONSE)
            return _make_otc_quotes_response([])

        return get

    @patch("main.market.services.requests.get")
    def test_fills_in_each_missing_date_from_the_market_that_quotes_it(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """The listed market is asked first and the OTC market only for what it
        lacks, and a security that was not asked for gets no close."""
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, "20261019"): _make_tse_quotes_response([_2330_ON_TSE]),
                (Market.OTC, "2026/10/19"): _make_otc_quotes_response([_6589_ON_OTC]),
                (Market.TSE, "20261020"): _make_tse_quotes_response(
                    [_6589_ON_TSE, _2330_ON_TSE]
                ),
            }
        )

        assert backfill_all_stocks_history(["6589"]) == []

        assert sorted(
            History.objects.values_list(
                "security_id", "date", "quantity", "close_price"
            )
        ) == [
            ("6589", date(2026, 10, 19), 2000, 55.0),
            ("6589", date(2026, 10, 20), 1000, 60.0),
        ]
        assert [call.kwargs["params"]["date"] for call in mock_get.call_args_list] == [
            "20261019",
            "2026/10/19",
            "20261020",
        ]

    @patch("main.market.services.requests.get")
    def test_skips_dates_the_security_already_has(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        History.objects.create(
            security_id="6589",
            frequency=Frequency.DAILY,
            date=date(2026, 10, 19),
            quantity=1,
            close_price=1.0,
        )
        mock_get.side_effect = self._serve(
            {(Market.TSE, "20261020"): _make_tse_quotes_response([_6589_ON_TSE])}
        )

        assert backfill_all_stocks_history(["6589"]) == []

        assert sorted(History.objects.values_list("date", "close_price")) == [
            (date(2026, 10, 19), 1.0),
            (date(2026, 10, 20), 60.0),
        ]
        assert [call.kwargs["params"]["date"] for call in mock_get.call_args_list] == [
            "20261020"
        ]

    @patch("main.market.services.requests.get")
    def test_reports_failed_requests_and_keeps_going(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        mock_get.side_effect = self._serve(
            {
                (Market.TSE, "20261019"): ReadTimeout(),
                (Market.OTC, "2026/10/19"): _make_otc_quotes_response([_6589_ON_OTC]),
                (Market.TSE, "20261020"): ReadTimeout(),
                (Market.OTC, "2026/10/20"): ReadTimeout(),
            }
        )

        assert backfill_all_stocks_history(["6589"]) == [
            (Market.TSE, date(2026, 10, 19)),
            (Market.TSE, date(2026, 10, 20)),
            (Market.OTC, date(2026, 10, 20)),
        ]

        assert list(History.objects.values_list("security_id", "date")) == [
            ("6589", date(2026, 10, 19))
        ]


@pytest.mark.django_db
class TestBackfillAllStocksHistoryCommand:
    @patch("main.market.services.requests.get")
    def test_rejects_ids_not_in_the_security_table(self, mock_get: Mock) -> None:
        Security.objects.create(id="6589", market=Market.TSE)

        with pytest.raises(CommandError, match=r"Not in the security table: 9999$"):
            call_command("backfill_all_stocks_history", "6589", "9999")

        mock_get.assert_not_called()


@pytest.mark.django_db
class TestUpdateMaterialFacts:
    @patch("main.market.services.requests.get")
    @patch("main.market.services.logger")
    def test_update_material_facts_api_error(
        self, mock_logger: Mock, mock_get: Mock
    ) -> None:
        mock_get.side_effect = Exception("API Error")

        update_material_facts()

        assert mock_logger.error.called


def _make_material_fact(
    market: str, security_id: str, title: str, published_at: datetime
) -> dict[str, str]:
    """A row of the TWSE or the TPEx material facts API."""
    published_at = timezone.localtime(published_at)
    row = {
        "發言日期": f"{published_at.year - 1911:03d}{published_at:%m%d}",  # ROC
        "發言時間": f"{published_at:%H%M%S}",
        "說明": "說明",
    }
    if market == Market.TSE:
        # The TWSE key of the title really ends with a space.
        return row | {"公司代號": security_id, "主旨 ": title}
    return row | {"SecuritiesCompanyCode": security_id, "主旨": title}


def _an_hour_ago() -> datetime:
    return (timezone.now() - timedelta(hours=1)).replace(microsecond=0)


def _make_otc_material_fact(title: str) -> dict[str, str]:
    return _make_material_fact(
        Market.OTC,
        "6488",
        title,
        datetime.combine(timezone.localdate(), time(14, 30), tzinfo=TAIPEI),
    )


def _fetch_material_facts(
    tse_rows: list[dict] | Exception, otc_rows: list[dict]
) -> None:
    def get(url: str, **_kwargs: object) -> Mock:
        if url == ThirdPartyApi.material_fact[Market.OTC]:
            return Mock(json=Mock(return_value=otc_rows))
        if isinstance(tse_rows, Exception):
            raise tse_rows
        return Mock(json=Mock(return_value=tse_rows))

    with patch("main.market.services.requests.get", side_effect=get):
        update_material_facts()


def _get_listed_fact_titles(sid: str) -> list[str]:
    company_info = call_view(
        list_company_info, "/api/stock-memo/company-info", {"sids": sid}
    )
    return [fact["title"] for fact in company_info[sid]["material_facts"]]


@pytest.mark.django_db
class TestUpdateMaterialFactsInDatabase:
    @pytest.fixture(autouse=True)
    def security(self) -> Security:
        Security.objects.create(id="2330", name="台積電", market=Market.TSE)
        Security.objects.create(id="2317", name="鴻海", market=Market.TSE)
        return Security.objects.create(
            id="6488", name="環球晶", market=Market.OTC, business=""
        )

    def test_stores_facts_of_both_markets(self) -> None:
        published_at = _an_hour_ago()

        _fetch_material_facts(
            [_make_material_fact(Market.TSE, "2330", "上市公司的消息", published_at)],
            [_make_material_fact(Market.OTC, "6488", "上櫃公司的消息", published_at)],
        )

        assert sorted(
            MaterialFact.objects.values_list(
                "security_id", "date_time", "title", "description"
            )
        ) == [
            ("2330", published_at, "上市公司的消息", "說明"),
            ("6488", published_at, "上櫃公司的消息", "說明"),
        ]

    @pytest.mark.scenario("STOCK-R12.1")
    def test_stores_a_new_fact(self) -> None:
        _fetch_material_facts([], [_make_otc_material_fact("新的重大消息")])

        assert _get_listed_fact_titles("6488") == ["新的重大消息"]

    @pytest.mark.scenario("STOCK-R12.2")
    def test_updates_a_fact_fetched_again(self) -> None:
        _fetch_material_facts([], [_make_otc_material_fact("修改前的標題")])
        _fetch_material_facts([], [_make_otc_material_fact("修改後的標題")])

        assert _get_listed_fact_titles("6488") == ["修改後的標題"]

    @pytest.mark.scenario("STOCK-R12.3")
    def test_stores_otc_facts_when_twse_fails(self) -> None:
        _fetch_material_facts(
            requests.ConnectionError("TWSE is down"),
            [_make_otc_material_fact("新的重大消息")],
        )

        assert _get_listed_fact_titles("6488") == ["新的重大消息"]

    @pytest.mark.scenario("STOCK-R12.4")
    def test_skips_facts_of_securities_not_in_the_table(self) -> None:
        published_at = _an_hour_ago()

        _fetch_material_facts(
            [
                _make_material_fact(Market.TSE, "2330", "台積電的消息", published_at),
                _make_material_fact(Market.TSE, "9999", "別家公司的消息", published_at),
            ],
            [],
        )

        assert _get_listed_fact_titles("2330") == ["台積電的消息"]
        assert list(MaterialFact.objects.values_list("security_id", flat=True)) == [
            "2330"
        ]
        assert not Security.objects.filter(pk="9999").exists()

    @pytest.mark.scenario("STOCK-R12.5")
    @patch("main.market.services.logger")
    def test_keeps_one_of_two_facts_with_the_same_publish_time(
        self, mock_logger: Mock
    ) -> None:
        """The data holds the two facts in the order they were published, so the
        later one in the data is the one to keep."""
        published_at = datetime.combine(
            timezone.localdate(), time(14, 30), tzinfo=TAIPEI
        )

        _fetch_material_facts(
            [
                _make_material_fact(Market.TSE, "2317", "鴻海的第一則", published_at),
                _make_material_fact(Market.TSE, "2317", "鴻海的第二則", published_at),
                _make_material_fact(Market.TSE, "2330", "台積電的消息", published_at),
            ],
            [],
        )

        assert _get_listed_fact_titles("2317") == ["鴻海的第二則"]
        assert _get_listed_fact_titles("2330") == ["台積電的消息"]
        mock_logger.warning.assert_called_once()

    def test_skips_malformed_rows(self) -> None:
        published_at = _an_hour_ago()
        malformed_rows = [
            _make_material_fact(Market.TSE, "2330", "日期錯誤", published_at)
            | {"發言日期": "abc"},
            {
                key: value
                for key, value in _make_material_fact(
                    Market.TSE, "2330", "沒有說明", published_at
                ).items()
                if key != "說明"
            },
            {
                key: value
                for key, value in _make_material_fact(
                    Market.TSE, "2330", "沒有公司代號", published_at
                ).items()
                if key != "公司代號"
            },
        ]

        _fetch_material_facts(
            [
                *malformed_rows,
                _make_material_fact(Market.TSE, "2317", "鴻海的消息", published_at),
            ],
            [],
        )

        assert list(MaterialFact.objects.values_list("title", flat=True)) == [
            "鴻海的消息"
        ]

    @pytest.mark.scenario("STOCK-R13.1", "STOCK-R13.2")
    def test_deletes_facts_published_more_than_30_days_ago(
        self, security: Security
    ) -> None:
        now = timezone.now()
        for title, age in (
            ("30 天又 2 小時前的重大消息", timedelta(days=30, hours=2)),
            ("29 天又 20 小時前的重大消息", timedelta(days=29, hours=20)),
        ):
            MaterialFact.objects.create(
                security=security, date_time=now - age, title=title, description=""
            )

        _fetch_material_facts([], [])

        assert _get_listed_fact_titles("6488") == ["29 天又 20 小時前的重大消息"]


def _make_taiex_month_response(rows: list[list[str]]) -> Mock:
    return _make_json_response(
        {
            "stat": "OK",
            "fields": ["日期", "開盤指數", "最高指數", "最低指數", "收盤指數"],
            "data": rows,
        }
    )


def _make_tpex_index_month_response(rows: list[list[str]]) -> Mock:
    return _make_json_response(
        {
            "stat": "ok",
            "tables": [
                {
                    "fields": ["日期", "開市", "最高", "最低", "收市", "漲/跌"],
                    "data": rows,
                }
            ],
        }
    )


@pytest.mark.django_db
@patch("main.market.services.sleep")
@patch("main.market.services.timezone.localdate", return_value=date(2026, 12, 10))
class TestCorrectMarketIndicesHistory:
    @patch("main.market.services.requests.get")
    def test_replaces_closes_from_since_date(
        self, mock_get: Mock, _mock_localdate: Mock, mock_sleep: Mock
    ) -> None:
        """A closing index taken from a wrong intraday point is replaced, so the
        index history page shows the close TWSE and TPEx publish, while closes
        before the given date, which nobody asked to correct, stay as they were."""
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2026, 11, 27), close_price=1.0, revision=1
        )
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2026, 12, 10), close_price=39006.05, revision=1
        )
        month_to_response = {
            "20261101": _make_taiex_month_response(
                [
                    ["115/11/27", "1", "1", "1", "38,000.00"],
                    ["115/11/30", "1", "1", "1", "38,100.50"],
                ]
            ),
            "20261201": _make_taiex_month_response(
                [["115/12/10", "1", "1", "1", "38,880.12"]]
            ),
            "2026/11/01": _make_tpex_index_month_response(
                [["2026/11/30", "1", "1", "1", "300.10", "1"]]
            ),
            "2026/12/01": _make_tpex_index_month_response(
                [["2026/12/10", "1", "1", "1", "310.27", "1"]]
            ),
        }
        mock_get.side_effect = lambda _url, params, timeout: month_to_response[
            params["date"]
        ]

        correct_market_indices_history(date(2026, 11, 30))

        rows = sorted(
            MarketIndexHistory.objects.values_list(
                "market", "date", "close_price", "revision"
            )
        )
        assert [row[:3] for row in rows] == [
            (Market.OTC, date(2026, 11, 30), 300.1),
            (Market.OTC, date(2026, 12, 10), 310.27),
            (Market.TSE, date(2026, 11, 27), 1.0),
            (Market.TSE, date(2026, 11, 30), 38100.5),
            (Market.TSE, date(2026, 12, 10), 38880.12),
        ]
        untouched_revision = rows[2][3]
        [corrected_revision] = {row[3] for row in rows if row[2] != 1.0}
        assert untouched_revision == 1
        assert corrected_revision > 1
        assert mock_sleep.call_count == 4

    @patch("main.market.services.requests.get")
    def test_skips_a_month_twse_has_no_data_for(
        self, mock_get: Mock, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """Before the first trading day of a month TWSE sends no data instead of an
        empty list, which is not an error."""
        month_to_response = {
            "20261201": _make_json_response(_TWSE_CLOSED_RESPONSE),
            "2026/12/01": _make_tpex_index_month_response([]),
        }
        mock_get.side_effect = lambda _url, params, timeout: month_to_response[
            params["date"]
        ]

        correct_market_indices_history(date(2026, 12, 1))

        assert not MarketIndexHistory.objects.exists()

    def test_rejects_a_date_after_today(
        self, _mock_localdate: Mock, _mock_sleep: Mock
    ) -> None:
        """A mistyped date after today would otherwise correct nothing and still
        look like a successful run."""
        with pytest.raises(ValueError):
            correct_market_indices_history(date(2026, 12, 11))

    @pytest.mark.parametrize(
        ("tpex_response", "expected_error"),
        [
            (ReadTimeout(), ReadTimeout),
            (_make_json_response({"stat": "error"}), ValueError),
        ],
    )
    @patch("main.market.services.requests.get")
    def test_writes_nothing_when_a_month_fails(
        self,
        mock_get: Mock,
        _mock_localdate: Mock,
        _mock_sleep: Mock,
        tpex_response: object,
        expected_error: type[Exception],
    ) -> None:
        """A failed month stops the command before it writes anything, so the
        stored closes stay consistent and a rerun starts over."""
        MarketIndexHistory.objects.create(
            market=Market.TSE, date=date(2026, 12, 10), close_price=39006.05, revision=1
        )

        def get(_url: str, params: dict, timeout: int) -> Mock:
            if "/" in params["date"]:
                if isinstance(tpex_response, Exception):
                    raise tpex_response
                return tpex_response
            return _make_taiex_month_response(
                [["115/12/10", "1", "1", "1", "38,880.12"]]
            )

        mock_get.side_effect = get

        with pytest.raises(expected_error):
            correct_market_indices_history(date(2026, 12, 1))

        assert list(
            MarketIndexHistory.objects.values_list("close_price", flat=True)
        ) == [39006.05]


class TestRocDateStringToDate:
    def test_roc_date_string_to_date_valid(self) -> None:
        result = roc_date_string_to_date("1121130")
        expected = date(2023, 11, 30)
        assert result == expected

    def test_roc_date_string_to_date_different_date(self) -> None:
        result = roc_date_string_to_date("1100101")
        expected = date(2021, 1, 1)
        assert result == expected

    def test_roc_date_string_to_date_leap_year(self) -> None:
        result = roc_date_string_to_date("1090229")
        expected = date(2020, 2, 29)
        assert result == expected

    def test_roc_date_string_to_date_invalid_format(self) -> None:
        with pytest.raises(ValueError):
            roc_date_string_to_date("invalid")

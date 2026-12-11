import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import date, datetime, time, timedelta
from time import time_ns
from typing import Any
from unittest.mock import Mock, patch
from zoneinfo import ZoneInfo

import pytest
import requests
from django.test import RequestFactory
from django.utils import timezone
from requests import ConnectTimeout, JSONDecodeError, ReadTimeout

from main.account import OAuthOrganization
from main.account.models import User
from main.market import Frequency, ThirdPartyApi, TradeType
from main.market.models import (
    Company,
    CompanyManager,
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    MaterialFact,
    StockInfo,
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
    update_company_list,
    update_market_indices_history,
    update_material_facts,
)
from main.market.views import search
from main.stock_memo.views import list_company_info


@pytest.mark.django_db
class TestFetchAndStoreRealtimeStockInfo:
    @pytest.fixture
    def mock_companies(self) -> list[Company]:
        companies = []
        for i, trade_type in enumerate([TradeType.TSE, TradeType.OTC]):
            company = Company.objects.create(
                stock_id=f"123{i}",
                name=f"Test Company {i}",
                trade_type=trade_type,
                business="Test business",
            )
            companies.append(company)
        return companies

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
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.Company.objects.filter")
    @patch("main.market.services.logger")
    def test_fetch_and_store_realtime_stock_info_success(
        self,
        mock_logger: Mock,
        mock_filter: Mock,
        mock_bulk_create: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
        mock_companies: list[Company],
        mock_json_response: dict[str, Any],
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "trade_type": TradeType.TSE}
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
            market_id=TradeType.TSE,
            date_=date(2023, 12, 1),
            minutes_after_opening=90,
            price=15050.0,
            fluct_price=50.0,
        )
        mock_bulk_create.assert_called_once()
        mock_store_stock_price.assert_called_once()
        stock_price_batch = mock_store_stock_price.call_args[0][0]
        assert len(stock_price_batch) == 1
        assert stock_price_batch[0].company_id == "1234"
        assert stock_price_batch[0].number == 90
        assert stock_price_batch[0].price == 102.5

    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.Company.objects.filter")
    def test_fetch_passes_empty_stock_price_batch_when_intraday_slot_is_none(
        self,
        mock_filter: Mock,
        mock_bulk_create: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
        mock_json_response: dict[str, Any],
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "trade_type": TradeType.TSE}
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

        mock_bulk_create.assert_called_once()
        mock_store_stock_price.assert_called_once()
        assert mock_store_stock_price.call_args[0][0] == []

    @pytest.mark.scenario("MKT-R2.2")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.Company.objects.filter")
    def test_fetch_stores_stock_price_from_bid_ask_without_deal_price(
        self,
        mock_filter: Mock,
        mock_bulk_create: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "trade_type": TradeType.TSE}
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
        assert stock_price_batch[0].company_id == "1234"
        assert stock_price_batch[0].number == 90
        assert stock_price_batch[0].price == 102.5
        assert stock_price_batch[0].fluct_price == 2.5

    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.Company.objects.filter")
    def test_fetch_uses_lower_price_bound_when_ask_has_zero_placeholder(
        self,
        mock_filter: Mock,
        mock_bulk_create: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "5274", "trade_type": TradeType.OTC}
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
        assert stock_price_batch[0].company_id == "5274"
        assert stock_price_batch[0].price == 8730.0
        assert stock_price_batch[0].fluct_price == -970.0

    @pytest.mark.scenario("MKT-R2.5")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.Company.objects.filter")
    def test_fetch_skips_stock_price_when_price_unavailable(
        self,
        mock_filter: Mock,
        mock_bulk_create: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "trade_type": TradeType.TSE}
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

        mock_bulk_create.assert_called_once_with(
            [],
            update_conflicts=True,
            update_fields=["date", "quantity", "close_price", "fluct_price"],
            unique_fields=["company_id"],
        )
        assert mock_store_stock_price.call_args[0][0] == []

    @pytest.mark.scenario("MKT-R4.1")
    @patch("main.market.services._bulk_store_stock_price_per_minute")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.Company.objects.filter")
    def test_fetch_skips_stock_price_when_date_not_today(
        self,
        mock_filter: Mock,
        mock_bulk_create: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_store_stock_price: Mock,
    ) -> None:
        mock_filter.return_value.values.return_value = [
            {"pk": "1234", "trade_type": TradeType.TSE}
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

        mock_bulk_create.assert_called_once_with(
            [],
            update_conflicts=True,
            update_fields=["date", "quantity", "close_price", "fluct_price"],
            unique_fields=["company_id"],
        )
        assert mock_store_stock_price.call_args[0][0] == []

    @pytest.mark.django_db(transaction=True)
    @pytest.mark.scenario("MKT-R2.1")
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    @patch("main.market.services.requests.get")
    @patch("main.market.services._store_market_index_per_minute")
    @patch("main.market.services.Company.objects.filter")
    def test_fetch_persists_stock_price_per_minute(
        self,
        mock_filter: Mock,
        mock_store_market: Mock,
        mock_get: Mock,
        mock_delete_cache: Mock,
    ) -> None:
        company = Company.objects.create(
            stock_id="1234",
            name="Test Company",
            trade_type=TradeType.TSE,
            business="Test business",
        )
        mock_filter.return_value.values.return_value = [
            {"pk": company.pk, "trade_type": TradeType.TSE}
        ]
        mock_response = Mock()
        mock_response.json.return_value = {
            "msgArray": [
                {
                    "c": company.pk,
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
            company=company, date=date(2023, 12, 1), number=90
        )
        assert record.price == 102.5
        assert record.fluct_price == 2.5
        mock_delete_cache.assert_called_once_with([company.pk])

    @patch("main.market.services.requests.get")
    @patch("main.market.services.Company.objects.filter")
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
    @patch("main.market.services.Company.objects.filter")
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
    @pytest.mark.parametrize("market_id", [TradeType.TSE, TradeType.OTC])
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
            market=TradeType.TSE,
            date=date(2023, 11, 30),
            number=270,
            price=14950.0,
            fluct_price=-50.0,
        )
        MarketIndexPerMinute.objects.create(
            market=TradeType.OTC,
            date=date(2023, 11, 30),
            number=270,
            price=150.0,
            fluct_price=1.0,
        )

        _store_market_index_per_minute(
            TradeType.TSE, date(2023, 12, 1), 0, 15000.0, 50.0
        )

        assert list(
            MarketIndexPerMinute.objects.order_by("market").values_list(
                "market", "date", "number"
            )
        ) == [
            (TradeType.OTC, date(2023, 11, 30), 270),
            (TradeType.TSE, date(2023, 12, 1), 0),
        ]


_TRADING_DATE = date(2023, 12, 1)


def _make_realtime_quote(symbol: str, **fields: str) -> dict:
    return {
        "c": symbol,
        "d": "20231201",
        "v": "1000",
        "y": "-",
        "z": "-",
        "a": "-",
        "b": "-",
        "u": "-",
        "w": "-",
    } | fields


@contextmanager
def _received_at(hour: int, minute: int) -> Iterator[None]:
    now = datetime.combine(
        _TRADING_DATE, time(hour, minute), tzinfo=ZoneInfo("Asia/Taipei")
    )
    with patch("main.market.services.timezone.localtime", return_value=now):
        yield


def _fetch_at(hour: int, minute: int, quotes: list[dict]) -> None:
    response = Mock()
    response.json.return_value = {"msgArray": quotes}
    with (
        _received_at(hour, minute),
        patch("main.market.services.requests.get", return_value=response),
        patch("main.market.services.TimeSeriesStockInfoCacheManager"),
    ):
        fetch_and_store_realtime_stock_info()


@pytest.mark.django_db(transaction=True)
class TestFetchAndStoreRealtimeStockInfoInDatabase:
    @pytest.fixture
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="2330", name="台積電", trade_type=TradeType.TSE, business="半導體"
        )

    @pytest.mark.scenario("MKT-R2.3")
    def test_only_bid_takes_upper_limit(self, company: Company) -> None:
        _fetch_at(
            10, 0, [_make_realtime_quote("2330", y="100", b="109.5", u="110", w="90")]
        )

        info = StockInfo.objects.get(company=company)
        assert (info.close_price, info.fluct_price) == (110.0, 10.0)

    @pytest.mark.scenario("MKT-R2.4")
    def test_no_deal_bid_or_ask_takes_yesterday_price(self, company: Company) -> None:
        _fetch_at(10, 0, [_make_realtime_quote("2330", y="100", u="110", w="90")])

        info = StockInfo.objects.get(company=company)
        assert (info.close_price, info.fluct_price) == (100.0, 0.0)

    @pytest.mark.scenario("MKT-R3.1")
    def test_quantity_is_lots_times_1000(self, company: Company) -> None:
        _fetch_at(10, 0, [_make_realtime_quote("2330", v="25000", y="100", z="102.5")])

        assert StockInfo.objects.get(company=company).quantity == 25_000_000

    @pytest.mark.scenario("MKT-R4.1")
    def test_closed_day_keeps_price_and_writes_no_close(self, company: Company) -> None:
        StockInfo.objects.create(
            company=company,
            date=_TRADING_DATE - timedelta(days=1),
            quantity=0,
            close_price=102.5,
            fluct_price=2.5,
        )
        quote = _make_realtime_quote("2330", d="20231130", y="100", z="105")

        _fetch_at(10, 0, [quote])
        with _received_at(15, 0):
            update_all_stocks_history()

        assert StockInfo.objects.get(company=company).close_price == 102.5
        assert not StockPricePerMinute.objects.exists()
        assert not History.objects.filter(date=_TRADING_DATE).exists()

    @pytest.mark.scenario("MKT-R5.1")
    def test_index_fetched_at_minute_adds_point(self) -> None:
        _fetch_at(10, 30, [_make_realtime_quote("t00", z="15000.0", y="14950.0")])

        assert list(
            MarketIndexPerMinute.objects.filter(market=TradeType.TSE).values_list(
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
            MarketIndexPerMinute.objects.filter(market=TradeType.TSE).values_list(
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
            MarketIndexPerMinute.objects.filter(market=TradeType.TSE).values_list(
                "number", "price"
            )
        ) == [(270, 15020.0)]

    @pytest.mark.scenario("MKT-R6.2")
    def test_stock_price_fetched_after_close_updates_closing_point(
        self, company: Company
    ) -> None:
        """A failed fetch after 13:30 must not leave the 13:30 point at a price from
        before the close, so every later fetch updates it."""
        StockPricePerMinute.objects.create(
            company=company,
            date=_TRADING_DATE,
            number=270,
            price=1000.0,
            fluct_price=0.0,
        )
        points = StockPricePerMinute.objects.filter(company=company).values_list(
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
        now = datetime(2023, 12, 1, hour, minute, tzinfo=ZoneInfo("Asia/Taipei"))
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
        now = datetime(2023, 12, 1, hour, minute, tzinfo=ZoneInfo("Asia/Taipei"))
        assert _get_intraday_five_minute_slot(now) == expected


@pytest.mark.django_db
class TestBulkStoreStockPricePerMinute:
    @pytest.fixture
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="2330", name="台積電", trade_type=TradeType.TSE, business="半導體"
        )

    @pytest.mark.scenario("MKT-R6.1")
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_upserts_same_day_and_invalidates_cache(
        self, mock_delete_cache: Mock, company: Company
    ) -> None:
        test_date = date(2023, 12, 1)
        _bulk_store_stock_price_per_minute(
            [
                StockPricePerMinute(
                    company_id=company.pk,
                    date=test_date,
                    number=90,
                    price=600.0,
                    fluct_price=5.0,
                )
            ]
        )

        record = StockPricePerMinute.objects.get(
            company=company, date=test_date, number=90
        )
        assert record.price == 600.0
        assert record.fluct_price == 5.0

        _bulk_store_stock_price_per_minute(
            [
                StockPricePerMinute(
                    company_id=company.pk,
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
        mock_delete_cache.assert_called_with([company.pk])

    @pytest.mark.scenario("MKT-R7.1")
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_deletes_stale_date_and_cache(
        self, mock_delete_cache: Mock, company: Company
    ) -> None:
        previous_date = date(2023, 11, 30)
        trading_date = date(2023, 12, 1)
        StockPricePerMinute.objects.create(
            company=company, date=previous_date, number=90, price=590.0, fluct_price=3.0
        )

        _bulk_store_stock_price_per_minute(
            [
                StockPricePerMinute(
                    company_id=company.pk,
                    date=trading_date,
                    number=90,
                    price=600.0,
                    fluct_price=5.0,
                )
            ]
        )

        assert not StockPricePerMinute.objects.filter(date=previous_date).exists()
        record = StockPricePerMinute.objects.get(
            company=company, date=trading_date, number=90
        )
        assert record.price == 600.0
        mock_delete_cache.assert_called_once_with([company.pk])

    @pytest.mark.scenario("MKT-R7.1")
    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_deletes_stale_dates_in_bulk(
        self, mock_delete_cache: Mock
    ) -> None:
        previous_date = date(2023, 11, 30)
        trading_date = date(2023, 12, 1)
        companies = [
            Company.objects.create(
                stock_id="2330",
                name="台積電",
                trade_type=TradeType.TSE,
                business="半導體",
            ),
            Company.objects.create(
                stock_id="2317", name="鴻海", trade_type=TradeType.TSE, business="電子"
            ),
        ]
        for company in companies:
            StockPricePerMinute.objects.create(
                company=company,
                date=previous_date,
                number=90,
                price=100.0,
                fluct_price=1.0,
            )

        _bulk_store_stock_price_per_minute(
            [
                StockPricePerMinute(
                    company_id=company.pk,
                    date=trading_date,
                    number=90,
                    price=200.0,
                    fluct_price=2.0,
                )
                for company in companies
            ]
        )

        assert StockPricePerMinute.objects.filter(date=previous_date).count() == 0
        assert StockPricePerMinute.objects.filter(date=trading_date).count() == 2
        mock_delete_cache.assert_called_once()
        assert set(mock_delete_cache.call_args[0][0]) == {
            company.pk for company in companies
        }

    @patch("main.market.services.TimeSeriesStockInfoCacheManager.delete_many")
    def test_bulk_store_stock_price_per_minute_skips_empty_batch(
        self, mock_delete_cache: Mock
    ) -> None:
        _bulk_store_stock_price_per_minute([])
        mock_delete_cache.assert_not_called()


@pytest.mark.django_db
class TestUpdateCompanyList:
    @patch("main.market.services.requests.get")
    @patch("main.market.services.Company.objects.get_or_create")
    @patch("main.market.services.Company.objects.filter")
    @patch("main.market.services.StockInfo.objects.bulk_create")
    @patch("main.market.services.logger")
    @patch("main.market.services.sleep")
    def test_update_company_list_success(
        self,
        mock_sleep: Mock,
        mock_logger: Mock,
        mock_bulk_create: Mock,
        mock_filter: Mock,
        mock_get_or_create: Mock,
        mock_get: Mock,
    ) -> None:
        tse_response = [
            {"SecuritiesCompanyCode": "1234"},
            {"SecuritiesCompanyCode": "5678"},
        ]
        otc_response = [{"Code": "9999"}, {"Code": "8888"}]

        mock_get.side_effect = [
            Mock(json=Mock(return_value=tse_response)),
            Mock(json=Mock(return_value=otc_response)),
        ]

        mock_filter.return_value = []

        mock_get_or_create.side_effect = [
            (Mock(pk="1234"), True),
            (Mock(pk="5678"), True),
            (Mock(pk="9999"), True),
            (Mock(pk="8888"), True),
        ]

        update_company_list()

        assert mock_get.call_count == 2
        assert mock_get_or_create.call_count == 4
        mock_bulk_create.assert_called_once()
        mock_logger.info.assert_any_call("Start updating company list.")
        mock_logger.info.assert_any_call("Company list updated!")

    @patch("main.market.services.requests.get")
    @patch("main.market.services.logger")
    def test_update_company_list_api_error(
        self, mock_logger: Mock, mock_get: Mock
    ) -> None:
        mock_get.side_effect = Exception("API Error")

        update_company_list()

        assert mock_logger.error.called


def _search(keyword: str) -> list[dict]:
    request = RequestFactory().get("/api/market/search", {"keyword": keyword})
    request.user = User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="search_user",
        email="search@example.com",
        username="searchuser",
    )
    with patch("main.core.decorators.rate_limit.LUA_SCRIPT", Mock(return_value=1)):
        response = search(request)
    return json.loads(response.content)["data"]


@pytest.mark.django_db(transaction=True)
@pytest.mark.scenario("MKT-R10.1")
@patch("main.market.services.sleep")
@patch.object(
    CompanyManager,
    "fetch_company_info",
    return_value={"name": "台泥", "trade_type": TradeType.TSE, "business": ""},
)
def test_new_stock_is_listed_at_zero_until_its_first_quote(
    _mock_fetch_company_info: Mock, _mock_sleep: Mock
) -> None:
    with patch(
        "main.market.services.requests.get",
        side_effect=[
            Mock(json=Mock(return_value=[{"Code": "1101"}])),
            Mock(json=Mock(return_value=[])),
        ],
    ):
        update_company_list()

    assert _search("1101") == [
        {"sid": "1101", "name": "台泥", "quantity": 0, "close": 0, "fluct_price": 0}
    ]

    _fetch_at(10, 0, [_make_realtime_quote("1101", y="39.5", z="40")])

    assert StockInfo.objects.get(company_id="1101").close_price == 40


@pytest.mark.django_db
class TestUpdateAllStocksHistory:
    @pytest.fixture
    def stock_info(self) -> StockInfo:
        company = Company.objects.create(
            stock_id="1234",
            name="Test Company",
            trade_type=TradeType.TSE,
            business="Test business",
        )
        return StockInfo.objects.create(
            company=company,
            date=date.today(),
            quantity=1000000,
            close_price=100.5,
            fluct_price=2.3,
        )

    @pytest.mark.scenario("MKT-R8.1")
    @patch("main.market.services.timezone.localdate", return_value=_TRADING_DATE)
    def test_writes_closes_and_closing_index_from_last_point(
        self, _mock_localdate: Mock
    ) -> None:
        company = Company.objects.create(stock_id="2330", trade_type=TradeType.TSE)
        StockInfo.objects.create(
            company=company,
            date=_TRADING_DATE,
            quantity=25_000_000,
            close_price=1000.0,
            fluct_price=0.0,
        )
        for number, price in ((0, 14900.0), (270, 15000.0)):
            MarketIndexPerMinute.objects.create(
                market=TradeType.TSE,
                date=_TRADING_DATE,
                number=number,
                price=price,
                fluct_price=0.0,
            )

        update_all_stocks_history()

        assert list(
            History.objects.filter(company=company).values_list(
                "date", "close_price", "quantity"
            )
        ) == [(_TRADING_DATE, 1000.0, 25_000_000)]
        assert list(
            MarketIndexHistory.objects.filter(market=TradeType.TSE).values_list(
                "date", "close_price"
            )
        ) == [(_TRADING_DATE, 15000.0)]

    def test_update_market_indices_history(self) -> None:
        """Today's closes share one revision taken from the write time, so it keeps
        growing after a database restore and a client that synced up to an earlier
        revision receives them."""
        today = date.today()
        MarketIndexPerMinute.objects.create(
            market=TradeType.TSE,
            date=today,
            number=270,
            price=15000.0,
            fluct_price=50.0,
        )
        MarketIndexPerMinute.objects.create(
            market=TradeType.OTC, date=today, number=270, price=220.0, fluct_price=1.5
        )

        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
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
        assert [row[:2] for row in rows] == [
            (TradeType.OTC, 220.0),
            (TradeType.TSE, 15000.0),
        ]
        assert otc_revision == tse_revision >= microseconds_before_write

    def test_update_market_indices_history_after_the_clock_moves_back(self) -> None:
        """A revision above the write time, left by a clock that moved back, still
        gets a larger one, so a client that synced up to it receives the closes."""
        today = date.today()
        MarketIndexPerMinute.objects.create(
            market=TradeType.TSE,
            date=today,
            number=270,
            price=15000.0,
            fluct_price=50.0,
        )
        MarketIndexPerMinute.objects.create(
            market=TradeType.OTC, date=today, number=270, price=220.0, fluct_price=1.5
        )

        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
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

    @patch("main.market.services.update_market_indices_history")
    @patch("main.market.services.History.objects.bulk_create")
    @patch("main.market.services.History.objects.filter")
    @patch("main.market.services.StockInfo.objects.filter")
    def test_update_all_stocks_history(
        self,
        mock_stock_filter: Mock,
        mock_history_filter: Mock,
        mock_bulk_create: Mock,
        mock_update_market_indices_history: Mock,
        stock_info: StockInfo,
    ) -> None:
        mock_stock_filter.return_value.select_related.return_value = [stock_info]
        mock_history_filter.return_value.delete.return_value = None

        update_all_stocks_history()

        mock_bulk_create.assert_called_once()
        mock_history_filter.assert_called_once()
        mock_update_market_indices_history.assert_called_once()

    @pytest.mark.scenario("MKT-R9.1")
    @patch("main.market.services.timezone.localdate", return_value=date(2026, 10, 21))
    def test_deletes_closes_older_than_365_days(self, _mock_localdate: Mock) -> None:
        company = Company.objects.create(stock_id="2330", trade_type=TradeType.TSE)
        for day in (date(2025, 10, 20), date(2025, 10, 21)):
            History.objects.create(
                company=company,
                frequency=Frequency.DAILY,
                date=day,
                quantity=0,
                close_price=900.0,
            )
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2025, 9, 16),
            close_price=15000.0,
            revision=1,
        )

        update_all_stocks_history()

        assert list(
            History.objects.filter(company=company).values_list("date", flat=True)
        ) == [date(2025, 10, 21)]
        assert MarketIndexHistory.objects.filter(
            market=TradeType.TSE, date=date(2025, 9, 16)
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
    def companies(self) -> None:
        Company.objects.create(stock_id="2330", trade_type=TradeType.TSE)
        Company.objects.create(stock_id="2317", trade_type=TradeType.TSE)
        Company.objects.create(stock_id="6488", trade_type=TradeType.OTC)

    @patch("main.market.services.requests.get")
    def test_fills_in_missing_closes(
        self, mock_get: Mock, _mock_localdate: Mock, mock_sleep: Mock
    ) -> None:
        """Only the missing closes are fetched, so a rerun is cheap and never
        replaces a close the daily cron job stored."""
        History.objects.create(
            company_id="2330",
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
            History.objects.values_list("company_id", "date", "quantity", "close_price")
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
            (TradeType.TSE, date(2026, 10, 19)),
            (TradeType.TSE, date(2026, 10, 20)),
        ]

        assert sorted(History.objects.values_list("company_id", "date")) == [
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


@pytest.mark.django_db
class TestUpdateMaterialFacts:
    @patch("main.market.services.requests.get")
    @patch("main.market.services.Company.objects.get_or_create")
    @patch("main.market.services.Company.objects.filter")
    @patch("main.market.services.MaterialFact.objects.bulk_create")
    @patch("main.market.services.MaterialFact.objects.filter")
    @patch("main.market.services.logger")
    @patch("main.market.services.sleep")
    def test_update_material_facts_success(
        self,
        mock_sleep: Mock,
        mock_logger: Mock,
        mock_fact_filter: Mock,
        mock_bulk_create: Mock,
        mock_company_filter: Mock,
        mock_get_or_create: Mock,
        mock_get: Mock,
    ) -> None:
        tse_response = [
            {
                "公司代號": "1234",
                "發言日期": "1121130",
                "發言時間": "143000",
                "主旨 ": "Test announcement",
                "說明": "Test description",
            }
        ]
        otc_response = [
            {
                "SecuritiesCompanyCode": "5678",
                "發言日期": "1121201",
                "發言時間": "150000",
                "主旨": "OTC announcement",
                "說明": "OTC description",
            }
        ]

        mock_get.side_effect = [
            Mock(json=Mock(return_value=tse_response)),
            Mock(json=Mock(return_value=otc_response)),
        ]

        mock_company_filter.return_value.values.return_value = [
            {"pk": "1234"},
            {"pk": "5678"},
        ]

        mock_fact_filter.return_value.delete.return_value = None

        update_material_facts()

        assert mock_bulk_create.call_count == 2
        mock_logger.info.assert_any_call("Start fetching material facts.")
        mock_logger.info.assert_any_call("Material facts updated!")

    @patch("main.market.services.requests.get")
    @patch("main.market.services.logger")
    def test_update_material_facts_api_error(
        self, mock_logger: Mock, mock_get: Mock
    ) -> None:
        mock_get.side_effect = Exception("API Error")

        update_material_facts()

        assert mock_logger.error.called


def _make_otc_material_fact(title: str) -> dict[str, str]:
    """A fact 6488 published at 14:30 today, as TPEx's open data lists it."""
    today = timezone.localdate()
    return {
        "SecuritiesCompanyCode": "6488",
        "發言日期": f"{today.year - 1911:03d}{today.month:02d}{today.day:02d}",
        "發言時間": "143000",
        "主旨": title,
        "說明": "說明",
    }


def _fetch_material_facts(
    tse_rows: list[dict] | Exception, otc_rows: list[dict]
) -> None:
    def get(url: str, **_kwargs: object) -> Mock:
        if url == ThirdPartyApi.material_fact[TradeType.OTC]:
            return Mock(json=Mock(return_value=otc_rows))
        if isinstance(tse_rows, Exception):
            raise tse_rows
        return Mock(json=Mock(return_value=tse_rows))

    with patch("main.market.services.requests.get", side_effect=get):
        update_material_facts()


def _get_listed_fact_titles(sid: str) -> list[str]:
    """The titles of the facts that the stock's details page lists, as the backend
    answers them."""
    request = RequestFactory().get("/api/stock-memo/company-info", {"sids": sid})
    request.user = User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="facts_user",
        email="facts@example.com",
        username="factsuser",
    )
    with patch("main.core.decorators.rate_limit.LUA_SCRIPT", Mock(return_value=1)):
        response = list_company_info(request)
    return [
        fact["title"] for fact in json.loads(response.content)[sid]["material_facts"]
    ]


@pytest.mark.django_db
class TestUpdateMaterialFactsInDatabase:
    @pytest.fixture(autouse=True)
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="6488", name="環球晶", trade_type=TradeType.OTC, business=""
        )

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

    @pytest.mark.scenario("STOCK-R13.1", "STOCK-R13.2")
    def test_deletes_facts_older_than_30_days(self, company: Company) -> None:
        now = timezone.now()
        for days in (31, 29):
            MaterialFact.objects.create(
                company=company,
                date_time=now - timedelta(days=days),
                title=f"{days} 天前的重大消息",
                description="",
            )

        _fetch_material_facts([], [])

        assert _get_listed_fact_titles("6488") == ["29 天前的重大消息"]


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
            market=TradeType.TSE, date=date(2026, 11, 27), close_price=1.0, revision=1
        )
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2026, 12, 10),
            close_price=39006.05,
            revision=1,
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
            (TradeType.OTC, date(2026, 11, 30), 300.1),
            (TradeType.OTC, date(2026, 12, 10), 310.27),
            (TradeType.TSE, date(2026, 11, 27), 1.0),
            (TradeType.TSE, date(2026, 11, 30), 38100.5),
            (TradeType.TSE, date(2026, 12, 10), 38880.12),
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
            market=TradeType.TSE,
            date=date(2026, 12, 10),
            close_price=39006.05,
            revision=1,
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

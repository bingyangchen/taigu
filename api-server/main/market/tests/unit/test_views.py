import json
from datetime import date
from typing import Any
from unittest.mock import Mock, patch

import pytest
from _pytest.monkeypatch import MonkeyPatch
from django.http import JsonResponse
from django.test import RequestFactory

from main.account import OAuthOrganization
from main.account.models import User
from main.market import Frequency, TradeType
from main.market.cache import TimeSeriesStockInfo
from main.market.models import (
    Company,
    History,
    MarketIndexHistory,
    StockInfo,
    StockPricePerMinute,
)
from main.market.views import (
    current_stock_info,
    historical_prices,
    intraday_prices,
    market_index,
    market_index_historical_prices,
    search,
)


@pytest.mark.django_db
class TestMarketIndexView:
    @pytest.fixture(autouse=True)
    def mock_rate_limit(self, monkeypatch: MonkeyPatch) -> None:
        mock_lua_script = Mock(return_value=1)
        monkeypatch.setattr(
            "main.core.decorators.rate_limit.LUA_SCRIPT", mock_lua_script
        )

    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def mock_cache_data(self) -> dict[str, Any]:
        return {
            "data": {
                30: {"date": date(2023, 12, 1), "price": 15000.0, "fluct_price": 50.0},
                60: {"date": date(2023, 12, 1), "price": 15050.0, "fluct_price": 100.0},
            }
        }

    @patch("main.market.views.TimeSeriesStockInfoCacheManager.get")
    def test_market_index_with_cache_hit(
        self,
        mock_get: Mock,
        request_factory: RequestFactory,
        mock_cache_data: dict[str, Any],
        user: User,
    ) -> None:
        cache_result = TimeSeriesStockInfo.model_validate(mock_cache_data)

        def get_side_effect(market_id: str) -> TimeSeriesStockInfo | None:
            if market_id in (TradeType.TSE, TradeType.OTC):
                return cache_result
            return None

        mock_get.side_effect = get_side_effect

        request = request_factory.get("/api/market/market-index/")
        request.user = user

        response = market_index(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert TradeType.TSE in data
        assert TradeType.OTC in data
        assert "date" in data
        assert data["date"] == "2023-12-01"
        assert data["dates"] == {
            TradeType.TSE: "2023-12-01",
            TradeType.OTC: "2023-12-01",
        }

        expected_data = {
            "30": 15000.0,
            "60": 15050.0,
            "yesterday_price": 14950.0,
            "last_fluct_price": 100.0,
        }
        assert data[TradeType.TSE] == expected_data
        assert data[TradeType.OTC] == expected_data

    @patch("main.market.views.TimeSeriesStockInfoCacheManager.get")
    @patch("main.market.views.TimeSeriesStockInfoCacheManager.set")
    @patch("main.market.views.MarketIndexPerMinute.objects.filter")
    def test_market_index_with_cache_miss(
        self,
        mock_filter: Mock,
        mock_set: Mock,
        mock_get: Mock,
        request_factory: RequestFactory,
        user: User,
    ) -> None:
        mock_get.return_value = None

        mock_row_30 = {
            "number": 30,
            "date": date(2023, 12, 1),
            "price": 15000.0,
            "fluct_price": 50.0,
        }

        mock_row_60 = {
            "number": 60,
            "date": date(2023, 12, 1),
            "price": 15050.0,
            "fluct_price": 100.0,
        }

        mock_market_data = [mock_row_30, mock_row_60]
        mock_queryset = Mock()
        mock_queryset.values.return_value = mock_market_data
        mock_filter.return_value = mock_queryset

        request = request_factory.get("/api/market/market-index/")
        request.user = user

        response = market_index(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert TradeType.TSE in data
        assert TradeType.OTC in data

        assert mock_set.call_count == 2

    @pytest.mark.parametrize("otc_date", [date(2023, 11, 30), None])
    @patch("main.market.views.TimeSeriesStockInfoCacheManager.get")
    def test_returns_each_markets_date_and_preserves_the_legacy_date(
        self,
        mock_get: Mock,
        otc_date: date | None,
        request_factory: RequestFactory,
        user: User,
    ) -> None:
        tse_date = date(2023, 12, 1)
        market_to_date = {TradeType.TSE: tse_date, TradeType.OTC: otc_date}

        def get_cached_market(market: str) -> TimeSeriesStockInfo:
            market_date = market_to_date[market]
            return TimeSeriesStockInfo.model_validate(
                {
                    "data": {30: {"date": market_date, "price": 100, "fluct_price": 1}}
                    if market_date
                    else {}
                }
            )

        mock_get.side_effect = get_cached_market
        request = request_factory.get("/api/market/market-index/")
        request.user = user

        data = json.loads(market_index(request).content)

        assert data["dates"] == {
            TradeType.TSE: tse_date.isoformat(),
            TradeType.OTC: otc_date.isoformat() if otc_date else None,
        }
        assert data["date"] == (otc_date or tse_date).isoformat()

    def test_market_index_method_not_allowed(
        self, request_factory: RequestFactory
    ) -> None:
        request = request_factory.post("/api/market/market-index/")

        response = market_index(request)

        assert response.status_code == 405


@pytest.mark.django_db
class TestCurrentStockInfoView:
    @pytest.fixture(autouse=True)
    def mock_rate_limit(self, monkeypatch: MonkeyPatch) -> None:
        mock_lua_script = Mock(return_value=1)
        monkeypatch.setattr(
            "main.core.decorators.rate_limit.LUA_SCRIPT", mock_lua_script
        )

    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def companies(self) -> list[Company]:
        return [
            Company.objects.create(
                stock_id="1234",
                name="Company A",
                trade_type=TradeType.TSE,
                business="Business A",
            ),
            Company.objects.create(
                stock_id="5678",
                name="Company B",
                trade_type=TradeType.OTC,
                business="Business B",
            ),
        ]

    @pytest.fixture
    def stock_infos(self, companies: list[Company]) -> list[StockInfo]:
        return [
            StockInfo.objects.create(
                company=companies[0],
                date=date(2026, 10, 23),
                quantity=1000000,
                close_price=100.5,
                fluct_price=2.3,
            ),
            StockInfo.objects.create(
                company=companies[1],
                date=date.today(),
                quantity=2000000,
                close_price=50.25,
                fluct_price=-1.5,
            ),
        ]

    def test_current_stock_info_with_valid_sids(
        self, request_factory: RequestFactory, stock_infos: list[StockInfo], user: User
    ) -> None:
        request = request_factory.get("/api/market/current-stock-info/?sids=1234,5678")
        request.user = user

        response = current_stock_info(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "1234" in data
        assert "5678" in data

        assert data["1234"]["sid"] == "1234"
        assert data["1234"]["name"] == "Company A"
        assert data["1234"]["quantity"] == 1000000
        assert data["1234"]["close"] == 100.5
        assert data["1234"]["fluct_price"] == 2.3
        assert data["1234"]["date"] == "2026-10-23"
        assert data["1234"]["security_type"] is None

    def test_current_stock_info_with_empty_sids(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/market/current-stock-info/?sids=")
        request.user = user

        response = current_stock_info(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data == {}

    def test_current_stock_info_with_nonexistent_sids(
        self, request_factory: RequestFactory, stock_infos: list[StockInfo], user: User
    ) -> None:
        request = request_factory.get("/api/market/current-stock-info/?sids=9999,8888")
        request.user = user

        response = current_stock_info(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data == {}

    def test_current_stock_info_no_sids_parameter(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/market/current-stock-info/")
        request.user = user

        response = current_stock_info(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data == {}


@pytest.mark.django_db
class TestIntradayPricesView:
    @pytest.fixture(autouse=True)
    def mock_rate_limit(self, monkeypatch: MonkeyPatch) -> None:
        mock_lua_script = Mock(return_value=1)
        monkeypatch.setattr(
            "main.core.decorators.rate_limit.LUA_SCRIPT", mock_lua_script
        )

    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="2330", name="台積電", trade_type=TradeType.TSE, business="半導體"
        )

    @pytest.fixture
    def intraday_records(self, company: Company) -> list[StockPricePerMinute]:
        return [
            StockPricePerMinute.objects.create(
                company=company,
                date=date(2023, 12, 1),
                number=5,
                price=600.0,
                fluct_price=5.0,
            ),
            StockPricePerMinute.objects.create(
                company=company,
                date=date(2023, 12, 1),
                number=10,
                price=605.0,
                fluct_price=10.0,
            ),
        ]

    @patch("main.market.views.TimeSeriesStockInfoCacheManager.get")
    def test_intraday_prices_with_cache_hit(
        self,
        mock_get: Mock,
        request_factory: RequestFactory,
        company: Company,
        user: User,
    ) -> None:
        mock_get.return_value = TimeSeriesStockInfo.model_validate(
            {
                "data": {
                    5: {"date": date(2023, 12, 1), "price": 600.0, "fluct_price": 5.0},
                    10: {
                        "date": date(2023, 12, 1),
                        "price": 605.0,
                        "fluct_price": 10.0,
                    },
                }
            }
        )

        request = request_factory.get("/api/market/intraday-prices/?sid=2330")
        request.user = user

        response = intraday_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["date"] == "2023-12-01"
        assert data["5"] == 600.0
        assert data["10"] == 605.0
        assert data["yesterday_price"] == 595.0
        assert data["last_fluct_price"] == 10.0

    @patch("main.market.views.TimeSeriesStockInfoCacheManager.get")
    @patch("main.market.views.TimeSeriesStockInfoCacheManager.set")
    def test_intraday_prices_with_cache_miss(
        self,
        mock_set: Mock,
        mock_get: Mock,
        request_factory: RequestFactory,
        intraday_records: list[StockPricePerMinute],
        user: User,
    ) -> None:
        mock_get.return_value = None

        request = request_factory.get("/api/market/intraday-prices/?sid=2330")
        request.user = user

        response = intraday_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["date"] == "2023-12-01"
        assert data["5"] == 600.0
        assert data["10"] == 605.0
        assert data["yesterday_price"] == 595.0
        assert data["last_fluct_price"] == 10.0
        mock_set.assert_called_once()

    def test_intraday_prices_missing_sid(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/market/intraday-prices/")
        request.user = user

        response = intraday_prices(request)

        assert response.status_code == 400

    def test_intraday_prices_nonexistent_company(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/market/intraday-prices/?sid=9999")
        request.user = user

        response = intraday_prices(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert data["error"] == "Unknown Stock ID"

    @patch("main.market.views.TimeSeriesStockInfoCacheManager.get")
    @patch("main.market.views.TimeSeriesStockInfoCacheManager.set")
    def test_intraday_prices_no_data(
        self,
        mock_set: Mock,
        mock_get: Mock,
        request_factory: RequestFactory,
        company: Company,
        user: User,
    ) -> None:
        mock_get.return_value = None
        assert not StockPricePerMinute.objects.filter(company=company).exists()

        request = request_factory.get("/api/market/intraday-prices/?sid=2330")
        request.user = user

        response = intraday_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        data = json.loads(response.content)
        assert data["date"] is None
        assert data["yesterday_price"] == 0
        assert data["last_fluct_price"] == 0
        mock_set.assert_called_once()


@pytest.mark.django_db
class TestMarketIndexHistoricalPricesView:
    @pytest.fixture(autouse=True)
    def mock_rate_limit(self, monkeypatch: MonkeyPatch) -> None:
        mock_lua_script = Mock(return_value=1)
        monkeypatch.setattr(
            "main.core.decorators.rate_limit.LUA_SCRIPT", mock_lua_script
        )

    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    def test_market_index_historical_prices_success(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2023, 12, 2),
            close_price=15100.0,
            revision=2,
        )
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2023, 12, 1),
            close_price=15000.0,
            revision=1,
        )
        request = request_factory.get(
            "/api/market/market-index-historical-prices/?market=tse"
        )
        request.user = user

        response = market_index_historical_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        assert json.loads(response.content) == {
            "data": [
                {"date": "2023-12-01", "price": 15000.0},
                {"date": "2023-12-02", "price": 15100.0},
            ],
            "last_revision": 2,
        }

    def test_market_index_historical_prices_invalid_market(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get(
            "/api/market/market-index-historical-prices/?market=foo"
        )
        request.user = user

        response = market_index_historical_prices(request)

        assert response.status_code == 400

    @pytest.mark.parametrize(
        ("since_revision", "expected_response"),
        [
            (
                1,
                {
                    "data": [
                        {"date": "2023-12-01", "price": 14990.0},
                        {"date": "2023-12-03", "price": 15200.0},
                    ],
                    "last_revision": 3,
                },
            ),
            (3, {"data": [], "last_revision": 3}),
            (
                9,
                {
                    "data": [
                        {"date": "2023-12-01", "price": 14990.0},
                        {"date": "2023-12-02", "price": 15100.0},
                        {"date": "2023-12-03", "price": 15200.0},
                    ],
                    "last_revision": 3,
                },
            ),
        ],
    )
    def test_market_index_historical_prices_since_revision(
        self,
        request_factory: RequestFactory,
        user: User,
        since_revision: int,
        expected_response: dict,
    ) -> None:
        """A client gets only the closes written after the revision it has, which
        include a past close corrected later, and gets every close when its
        revision is one the server never reached, such as after a database
        restore, so its cache cannot stay stale."""
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2023, 12, 1),
            close_price=14990.0,
            revision=3,
        )
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2023, 12, 2),
            close_price=15100.0,
            revision=1,
        )
        MarketIndexHistory.objects.create(
            market=TradeType.TSE,
            date=date(2023, 12, 3),
            close_price=15200.0,
            revision=2,
        )
        request = request_factory.get(
            "/api/market/market-index-historical-prices/"
            f"?market=tse&since_revision={since_revision}"
        )
        request.user = user

        response = market_index_historical_prices(request)

        assert response.status_code == 200
        assert json.loads(response.content) == expected_response

    def test_market_index_historical_prices_invalid_since_revision(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get(
            "/api/market/market-index-historical-prices/?market=tse&since_revision=x"
        )
        request.user = user

        response = market_index_historical_prices(request)

        assert response.status_code == 400


@pytest.mark.django_db
class TestHistoricalPricesView:
    @pytest.fixture(autouse=True)
    def mock_rate_limit(self, monkeypatch: MonkeyPatch) -> None:
        mock_lua_script = Mock(return_value=1)
        monkeypatch.setattr(
            "main.core.decorators.rate_limit.LUA_SCRIPT", mock_lua_script
        )

    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="1234",
            name="Test Company",
            trade_type=TradeType.TSE,
            business="Test business",
        )

    @pytest.fixture
    def history_records(self, company: Company) -> list[History]:
        return [
            History.objects.create(
                company=company,
                frequency=Frequency.DAILY,
                date=date(2023, 12, 1),
                quantity=1000000,
                close_price=100.0,
            ),
            History.objects.create(
                company=company,
                frequency=Frequency.DAILY,
                date=date(2023, 12, 2),
                quantity=1100000,
                close_price=102.5,
            ),
            History.objects.create(
                company=company,
                frequency=Frequency.WEEKLY,
                date=date(2023, 12, 1),
                quantity=5000000,
                close_price=101.0,
            ),
        ]

    def test_historical_prices_default_frequency(
        self,
        request_factory: RequestFactory,
        history_records: list[History],
        user: User,
    ) -> None:
        request = request_factory.get("/api/market/historical-prices/?sid=1234")
        request.user = user

        response = historical_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 2

        for item in data["data"]:
            assert "date" in item
            assert "price" in item

    def test_historical_prices_with_weekly_frequency(
        self,
        request_factory: RequestFactory,
        history_records: list[History],
        user: User,
    ) -> None:
        request = request_factory.get(
            f"/api/market/historical-prices/?sid=1234&frequency={Frequency.WEEKLY}"
        )
        request.user = user

        response = historical_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 1

    def test_historical_prices_with_monthly_frequency(
        self,
        request_factory: RequestFactory,
        history_records: list[History],
        user: User,
    ) -> None:
        request = request_factory.get(
            f"/api/market/historical-prices/?sid=1234&frequency={Frequency.MONTHLY}"
        )
        request.user = user

        response = historical_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 0

    def test_historical_prices_nonexistent_company(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/market/historical-prices/?sid=9999")
        request.user = user

        response = historical_prices(request)

        assert response.status_code == 400
        data = json.loads(response.content)
        assert data["error"] == "Unknown Stock ID"

    def test_historical_prices_no_history_data(
        self, request_factory: RequestFactory, company: Company, user: User
    ) -> None:
        request = request_factory.get("/api/market/historical-prices/?sid=1234")
        request.user = user

        response = historical_prices(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 0


@pytest.mark.django_db
class TestSearchView:
    @pytest.fixture(autouse=True)
    def mock_rate_limit(self, monkeypatch: MonkeyPatch) -> None:
        mock_lua_script = Mock(return_value=1)
        monkeypatch.setattr(
            "main.core.decorators.rate_limit.LUA_SCRIPT", mock_lua_script
        )

    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def companies_and_stock_infos(self) -> list[tuple[Company, StockInfo]]:
        companies_data = [
            ("1234", "Taiwan Semiconductor"),
            ("2330", "TSMC Limited"),
            ("5678", "Apple Computer"),
            ("9999", "Microsoft Corp"),
        ]

        result = []
        for sid, name in companies_data:
            company = Company.objects.create(
                stock_id=sid, name=name, trade_type=TradeType.TSE, business="Technology"
            )
            stock_info = StockInfo.objects.create(
                company=company,
                date=date.today(),
                quantity=1000000,
                close_price=100.0,
                fluct_price=2.0,
            )
            result.append((company, stock_info))

        return result

    def test_search_by_stock_id(
        self,
        request_factory: RequestFactory,
        companies_and_stock_infos: list[tuple[Company, StockInfo]],
        user: User,
    ) -> None:
        request = request_factory.get("/api/market/search/?keyword=1234")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 1
        assert data["data"][0]["sid"] == "1234"
        assert data["data"][0]["name"] == "Taiwan Semiconductor"

    @pytest.mark.scenario("MKT-R16.2")
    def test_search_by_company_name(
        self,
        request_factory: RequestFactory,
        companies_and_stock_infos: list[tuple[Company, StockInfo]],
        user: User,
    ) -> None:
        request = request_factory.get("/api/market/search/?keyword=TSMC")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 1
        assert data["data"][0]["sid"] == "2330"
        assert data["data"][0]["name"] == "TSMC Limited"

    @pytest.mark.scenario("MKT-R16.1")
    def test_search_partial_match(
        self,
        request_factory: RequestFactory,
        companies_and_stock_infos: list[tuple[Company, StockInfo]],
        user: User,
    ) -> None:
        request = request_factory.get("/api/market/search/?keyword=23")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) >= 1
        assert any(item["sid"] == "2330" for item in data["data"])

    def test_search_case_insensitive(
        self,
        request_factory: RequestFactory,
        companies_and_stock_infos: list[tuple[Company, StockInfo]],
        user: User,
    ) -> None:
        request = request_factory.get("/api/market/search/?keyword=taiwan")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 1
        assert data["data"][0]["sid"] == "1234"

    def test_search_no_keyword(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/market/search/")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 0

    def test_search_no_results(
        self,
        request_factory: RequestFactory,
        companies_and_stock_infos: list[tuple[Company, StockInfo]],
        user: User,
    ) -> None:
        request = request_factory.get("/api/market/search/?keyword=nonexistent")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 0

    @pytest.mark.scenario("MKT-R16.3")
    def test_search_limit_results(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        for i in range(35):
            company = Company.objects.create(
                stock_id=f"TEST{i:02d}",
                name=f"Test Company {i}",
                trade_type=TradeType.TSE,
                business="Test",
            )
            StockInfo.objects.create(
                company=company,
                date=date.today(),
                quantity=1000000,
                close_price=100.0,
                fluct_price=1.0,
            )

        request = request_factory.get("/api/market/search/?keyword=TEST")
        request.user = user

        response = search(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "data" in data
        assert len(data["data"]) == 30

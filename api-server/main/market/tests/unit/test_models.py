from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from django.db import DataError, IntegrityError
from django.utils import timezone

from main.account import OAuthOrganization
from main.account.models import User
from main.cash_dividend.models import CashDividendRecord
from main.market import Frequency, Market, SecurityType
from main.market.models import (
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    MaterialFact,
    Security,
    StockPricePerMinute,
)
from main.trade_record.models import TradeRecord


@pytest.mark.django_db
class TestSecurityModel:
    @pytest.fixture
    def security_data(self) -> dict[str, Any]:
        return {
            "id": "1234",
            "name": "Test Company",
            "market": Market.TSE,
            "security_type": SecurityType.STOCK,
            "business": "Test business",
        }

    def test_security_creation(self, security_data: dict[str, Any]) -> None:
        security = Security.objects.create(**security_data)

        assert security.pk == "1234"
        assert security.name == "Test Company"
        assert security.market == Market.TSE
        assert security.business == "Test business"

    def test_new_security_is_listed_and_has_no_quote(
        self, security_data: dict[str, Any]
    ) -> None:
        Security.objects.create(**security_data)

        security = Security.objects.get(pk="1234")
        assert security.is_delisted is False
        assert (
            security.quote_date,
            security.quantity,
            security.price,
            security.fluct_price,
        ) == (None, None, None, None)

    def test_security_market_choices(self, security_data: dict[str, Any]) -> None:
        security_data["market"] = Market.TSE
        security = Security.objects.create(**security_data)
        assert security.market == Market.TSE

        security_data["id"] = "5678"
        security_data["market"] = Market.OTC
        security2 = Security.objects.create(**security_data)
        assert security2.market == Market.OTC

    def test_security_unique_constraint(self, security_data: dict[str, Any]) -> None:
        Security.objects.create(**security_data)

        with pytest.raises(IntegrityError):
            Security.objects.create(**security_data)

    def test_security_name_max_length(self, security_data: dict[str, Any]) -> None:
        security_data["name"] = "a" * 33

        with pytest.raises((IntegrityError, ValueError, DataError)):
            Security.objects.create(**security_data)

    def test_security_id_max_length(self, security_data: dict[str, Any]) -> None:
        security_data["id"] = "a" * 33

        with pytest.raises((IntegrityError, ValueError, DataError)):
            Security.objects.create(**security_data)


@pytest.mark.django_db
class TestMarketIndexPerMinuteModel:
    @pytest.fixture
    def market_index_data(self) -> dict[str, Any]:
        return {
            "market": Market.TSE,
            "date": timezone.localdate(),
            "number": 30,
            "price": 15000.5,
            "fluct_price": 50.2,
        }

    def test_market_index_creation(self, market_index_data: dict[str, Any]) -> None:
        market_index = MarketIndexPerMinute.objects.create(**market_index_data)

        assert market_index.market == Market.TSE
        assert market_index.date == timezone.localdate()
        assert market_index.number == 30
        assert market_index.price == 15000.5
        assert market_index.fluct_price == 50.2

    def test_market_index_unique_constraint(
        self, market_index_data: dict[str, Any]
    ) -> None:
        MarketIndexPerMinute.objects.create(**market_index_data)

        with pytest.raises(IntegrityError):
            MarketIndexPerMinute.objects.create(**market_index_data)

    def test_market_index_different_numbers_allowed(
        self, market_index_data: dict[str, Any]
    ) -> None:
        MarketIndexPerMinute.objects.create(**market_index_data)

        market_index_data["number"] = 31
        market_index2 = MarketIndexPerMinute.objects.create(**market_index_data)

        assert market_index2.number == 31


@pytest.mark.django_db
class TestStockPricePerMinuteModel:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market=Market.TSE, business="半導體"
        )

    @pytest.fixture
    def stock_price_data(self, security: Security) -> dict[str, Any]:
        return {
            "security": security,
            "date": timezone.localdate(),
            "number": 30,
            "price": 600.0,
            "fluct_price": 5.0,
        }

    def test_stock_price_per_minute_creation(
        self, stock_price_data: dict[str, Any]
    ) -> None:
        stock_price = StockPricePerMinute.objects.create(**stock_price_data)

        assert stock_price.security.pk == "2330"
        assert stock_price.date == timezone.localdate()
        assert stock_price.number == 30
        assert stock_price.price == 600.0
        assert stock_price.fluct_price == 5.0

    def test_stock_price_per_minute_unique_constraint(
        self, stock_price_data: dict[str, Any]
    ) -> None:
        StockPricePerMinute.objects.create(**stock_price_data)

        with pytest.raises(IntegrityError):
            StockPricePerMinute.objects.create(**stock_price_data)

    def test_stock_price_per_minute_different_numbers_allowed(
        self, stock_price_data: dict[str, Any]
    ) -> None:
        StockPricePerMinute.objects.create(**stock_price_data)

        stock_price_data["number"] = 35
        stock_price2 = StockPricePerMinute.objects.create(**stock_price_data)

        assert stock_price2.number == 35


@pytest.mark.django_db
class TestMarketIndexHistoryModel:
    @pytest.fixture
    def market_index_history_data(self) -> dict[str, Any]:
        return {
            "market": Market.TSE,
            "date": timezone.localdate(),
            "close_price": 15000.5,
            "revision": 1,
        }

    def test_market_index_history_creation(
        self, market_index_history_data: dict[str, Any]
    ) -> None:
        market_index_history = MarketIndexHistory.objects.create(
            **market_index_history_data
        )

        assert market_index_history.market == Market.TSE
        assert market_index_history.date == timezone.localdate()
        assert market_index_history.close_price == 15000.5

    def test_market_index_history_unique_constraint(
        self, market_index_history_data: dict[str, Any]
    ) -> None:
        MarketIndexHistory.objects.create(**market_index_history_data)

        with pytest.raises(IntegrityError):
            MarketIndexHistory.objects.create(**market_index_history_data)


@pytest.mark.django_db
class TestHistoryModel:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="1234", name="Test Company", market=Market.TSE, business="Test business"
        )

    @pytest.fixture
    def history_data(self, security: Security) -> dict[str, Any]:
        return {
            "security": security,
            "frequency": Frequency.DAILY,
            "date": timezone.localdate(),
            "quantity": 1000000,
            "close_price": 100.5,
        }

    def test_history_creation(self, history_data: dict[str, Any]) -> None:
        history = History.objects.create(**history_data)

        assert history.security.pk == "1234"
        assert history.frequency == Frequency.DAILY
        assert history.date == timezone.localdate()
        assert history.quantity == 1000000
        assert history.close_price == 100.5

    def test_history_unique_constraint(self, history_data: dict[str, Any]) -> None:
        History.objects.create(**history_data)

        with pytest.raises(IntegrityError):
            History.objects.create(**history_data)

    def test_history_different_frequencies_allowed(
        self, history_data: dict[str, Any]
    ) -> None:
        History.objects.create(**history_data)

        history_data["frequency"] = Frequency.WEEKLY
        history2 = History.objects.create(**history_data)

        assert history2.frequency == Frequency.WEEKLY

    def test_history_frequency_choices(self, history_data: dict[str, Any]) -> None:
        for frequency in [Frequency.DAILY, Frequency.WEEKLY, Frequency.MONTHLY]:
            history_data["frequency"] = frequency
            history_data["date"] = timezone.localdate() - timedelta(
                days=len(Frequency.ALL)
            )
            history = History.objects.create(**history_data)
            assert history.frequency == frequency


@pytest.mark.django_db
class TestMaterialFactModel:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="1234", name="Test Company", market=Market.TSE, business="Test business"
        )

    @pytest.fixture
    def material_fact_data(self, security: Security) -> dict[str, Any]:
        return {
            "security": security,
            "date_time": datetime.now(UTC),
            "title": "Important Announcement",
            "description": "This is an important announcement for shareholders",
        }

    def test_material_fact_creation(self, material_fact_data: dict[str, Any]) -> None:
        material_fact = MaterialFact.objects.create(**material_fact_data)

        assert material_fact.security.pk == "1234"
        assert material_fact.title == "Important Announcement"
        assert (
            material_fact.description
            == "This is an important announcement for shareholders"
        )

    def test_material_fact_unique_constraint(
        self, material_fact_data: dict[str, Any]
    ) -> None:
        MaterialFact.objects.create(**material_fact_data)

        with pytest.raises(IntegrityError):
            MaterialFact.objects.create(**material_fact_data)


@pytest.mark.django_db
class TestTradeRecordModel:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="1234", name="Test Company", market=Market.TSE, business="Test business"
        )

    @pytest.fixture
    def trade_record_data(self, user: User, security: Security) -> dict[str, Any]:
        return {
            "owner": user,
            "security": security,
            "deal_time": timezone.localdate(),
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

    def test_trade_record_creation(self, trade_record_data: dict[str, Any]) -> None:
        trade_record = TradeRecord.objects.create(**trade_record_data)

        assert trade_record.owner.username == "testuser"
        assert trade_record.security.pk == "1234"
        assert trade_record.deal_time == timezone.localdate()
        assert trade_record.deal_price == 100.5
        assert trade_record.deal_quantity == 1000
        assert trade_record.handling_fee == 50

    def test_trade_record_security_protect_delete(
        self, trade_record_data: dict[str, Any]
    ) -> None:
        security = trade_record_data["security"]
        TradeRecord.objects.create(**trade_record_data)

        with pytest.raises((IntegrityError, Exception)):
            security.delete()

    def test_trade_record_user_cascade_delete(
        self, trade_record_data: dict[str, Any]
    ) -> None:
        user = trade_record_data["owner"]
        trade_record = TradeRecord.objects.create(**trade_record_data)

        user.delete()

        assert not TradeRecord.objects.filter(pk=trade_record.pk).exists()


@pytest.mark.django_db
class TestCashDividendRecordModel:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="1234", name="Test Company", market=Market.TSE, business="Test business"
        )

    @pytest.fixture
    def cash_dividend_data(self, user: User, security: Security) -> dict[str, Any]:
        return {
            "owner": user,
            "security": security,
            "deal_time": timezone.localdate(),
            "cash_dividend": 500,
        }

    def test_cash_dividend_record_creation(
        self, cash_dividend_data: dict[str, Any]
    ) -> None:
        cash_dividend = CashDividendRecord.objects.create(**cash_dividend_data)

        assert cash_dividend.owner.username == "testuser"
        assert cash_dividend.security.pk == "1234"
        assert cash_dividend.deal_time == timezone.localdate()
        assert cash_dividend.cash_dividend == 500

    def test_cash_dividend_record_security_protect_delete(
        self, cash_dividend_data: dict[str, Any]
    ) -> None:
        security = cash_dividend_data["security"]
        CashDividendRecord.objects.create(**cash_dividend_data)

        with pytest.raises((IntegrityError, Exception)):
            security.delete()

    def test_cash_dividend_record_user_cascade_delete(
        self, cash_dividend_data: dict[str, Any]
    ) -> None:
        user = cash_dividend_data["owner"]
        cash_dividend = CashDividendRecord.objects.create(**cash_dividend_data)

        user.delete()

        assert not CashDividendRecord.objects.filter(pk=cash_dividend.pk).exists()

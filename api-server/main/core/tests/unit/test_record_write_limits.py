import json
from dataclasses import dataclass, field
from datetime import date
from typing import Any

import pytest
from django.http import HttpResponse
from django.test import Client

from main.account import ACCESS_COOKIE_NAME, OAuthOrganization
from main.account.models import User
from main.account.services.tokens import issue_token_pair
from main.cash_dividend.models import CashDividendRecord
from main.core.decorators.rate_limit import redis
from main.handling_fee.models import HandlingFeeDiscountRecord
from main.market.models import Security
from main.trade_plan.models import TradePlan
from main.trade_record.models import TradeRecord


@dataclass(frozen=True)
class _Write:
    model: type
    path: str
    body: dict[str, Any] = field(hash=False)


_TRADE_RECORD = _Write(
    TradeRecord,
    "/api/trade-records",
    {
        "sid": "2330",
        "deal_time": "2026-12-01",
        "deal_price": 1000,
        "deal_quantity": 1000,
        "handling_fee": 20,
    },
)
_CASH_DIVIDEND = _Write(
    CashDividendRecord,
    "/api/cash-dividends",
    {"sid": "2330", "deal_time": "2026-12-01", "cash_dividend": 1000},
)
_TRADE_PLAN = _Write(
    TradePlan,
    "/api/trade-plans",
    {"sid": "2330", "plan_type": "buy", "target_price": 1000, "target_quantity": 1000},
)
_DISCOUNT = _Write(
    HandlingFeeDiscountRecord,
    "/api/handling-fee/discount",
    {"date": "2026-12-01", "amount": 200},
)


@pytest.mark.django_db
class TestRecordWriteLimits:
    @pytest.fixture(autouse=True)
    def security(self) -> Security:
        return Security.objects.create(id="2330", name="台積電")

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="record-writer",
            email="writer@example.com",
            username="Record Writer",
        )

    @pytest.fixture
    def browser(self, user: User) -> Client:
        browser = Client()
        browser.cookies[ACCESS_COOKIE_NAME] = issue_token_pair(user).access_token
        return browser

    def _create(self, browser: Client, write: _Write) -> HttpResponse:
        return browser.post(write.path, write.body, content_type="application/json")

    def _use_up_quotas(self, user: User) -> None:
        """
        Uses up the daily quota of every operation the user has done, and refills the
        limit per second.
        """
        for key in redis.scan_iter(match=f"rate_limit:*:{user.id}", count=1000):
            if ":1000:" in key:
                redis.hset(key, "quota", 0)
            else:
                redis.delete(key)

    @pytest.mark.scenario("REC-R30.1", "REC-R30.4")
    @pytest.mark.parametrize(
        ("write", "other_write"),
        [
            pytest.param(_TRADE_RECORD, _DISCOUNT, id="trade record"),
            pytest.param(_CASH_DIVIDEND, _TRADE_RECORD, id="cash dividend"),
            pytest.param(_TRADE_PLAN, _TRADE_RECORD, id="trade plan"),
            pytest.param(_DISCOUNT, _TRADE_RECORD, id="handling fee discount"),
        ],
    )
    def test_creating_too_many_is_rejected(
        self, browser: Client, user: User, write: _Write, other_write: _Write
    ) -> None:
        assert self._create(browser, write).status_code == 200
        self._use_up_quotas(user)

        response = self._create(browser, write)

        assert response.status_code == 429
        assert response.json() == {"message": "操作太頻繁，請稍後再試。"}
        assert write.model.objects.count() == 1
        assert self._create(browser, other_write).status_code == 200

    @pytest.mark.scenario("REC-R30.2")
    def test_creating_works_again_after_2_minutes(
        self, browser: Client, user: User
    ) -> None:
        assert self._create(browser, _TRADE_RECORD).status_code == 200
        self._use_up_quotas(user)
        for key in redis.scan_iter(match=f"rate_limit:*:{user.id}", count=1000):
            redis.hincrby(key, "timestamp_ms", -120 * 1000)

        response = self._create(browser, _TRADE_RECORD)

        assert response.status_code == 200
        assert TradeRecord.objects.count() == 2

    @pytest.mark.scenario("REC-R30.3")
    def test_editing_too_many_trade_records_still_allows_deleting(
        self, browser: Client, user: User, security: Security
    ) -> None:
        edited, deleted = (
            TradeRecord.objects.create(
                owner=user,
                security=security,
                deal_time=date(2026, 12, 1),
                deal_price=1000,
                deal_quantity=1000,
                handling_fee=20,
            )
            for _ in range(2)
        )

        def edit(deal_price: int) -> HttpResponse:
            return browser.post(
                f"/api/trade-records/{edited.pk}",
                json.dumps(_TRADE_RECORD.body | {"deal_price": deal_price}),
                content_type="application/json",
            )

        assert edit(1100).status_code == 200
        self._use_up_quotas(user)

        response = edit(1200)

        assert response.status_code == 429
        assert response.json() == {"message": "操作太頻繁，請稍後再試。"}
        edited.refresh_from_db()
        assert edited.deal_price == 1100
        assert browser.delete(f"/api/trade-records/{deleted.pk}").status_code == 200
        assert not TradeRecord.objects.filter(pk=deleted.pk).exists()

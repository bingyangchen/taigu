import json
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from _pytest.monkeypatch import MonkeyPatch
from django.http import HttpRequest, JsonResponse
from django.test import RequestFactory
from django.utils import timezone

from main.account import OAuthOrganization
from main.account.models import User
from main.billing.models import BillingProfile, Plan, SubscriptionStatus
from main.billing.services.entitlements import serialize_entitlements
from main.cash_dividend.models import CashDividendRecord
from main.favorite.models import Favorite
from main.favorite.views import _create_favorite, list_favorites
from main.market.models import Company
from main.trade_plan.models import TradePlan
from main.trade_plan.views import create_trade_plan
from main.trade_record.models import TradeRecord
from main.trade_record.views import _create as create_trade_record
from main.trade_record.views import _delete as delete_trade_record
from main.trade_record.views import _update as update_trade_record

TAIPEI = ZoneInfo("Asia/Taipei")

# The ten stocks a user at the Free holdings quota holds, 2330 first.
HELD_SIDS = [
    "2330",
    "2317",
    "2454",
    "2412",
    "2882",
    "2881",
    "1301",
    "1303",
    "2002",
    "2308",
]
OTHER_SID = "2603"
EXTRA_FAVORITE_SIDS = ["0050", "0056"]

# Records and favorites are made at this time unless a test moves the clock.
NOW = datetime(2026, 10, 21, 10, 0, tzinfo=TAIPEI)
LAST_MONTH = datetime(2026, 9, 15, 12, 0, tzinfo=TAIPEI)

RECORDS_QUOTA_BODY = {
    "code": "QUOTA_EXCEEDED",
    "resource": "records",
    "message": "Free 方案每月最多只能新增 20 筆交易紀錄與現金股利。",
}


@pytest.fixture
def user() -> User:
    return User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="oauth-id",
        email="test@example.com",
        username="Test User",
    )


@pytest.fixture(autouse=True)
def companies() -> None:
    for sid in [*HELD_SIDS, OTHER_SID, *EXTRA_FAVORITE_SIDS]:
        Company.objects.create(stock_id=sid, name=f"Company {sid}", trade_type="tse")


@pytest.fixture(autouse=True)
def frozen_now(monkeypatch: MonkeyPatch) -> None:
    _freeze_time(monkeypatch, NOW)


def _freeze_time(monkeypatch: MonkeyPatch, now: datetime) -> None:
    monkeypatch.setattr("django.utils.timezone.now", lambda: now)


def _make_unsubscribed(user: User) -> None:
    BillingProfile.objects.create(
        user=user,
        plan=Plan.FREE,
        subscription_status=SubscriptionStatus.CANCELED,
        trial_started_at=timezone.now() - timedelta(days=40),
        trial_ends_at=timezone.now() - timedelta(days=9),
    )


def _make_trialing(user: User, *, trial_ends_at: datetime) -> None:
    BillingProfile.objects.create(
        user=user,
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.TRIALING,
        trial_started_at=trial_ends_at - timedelta(days=31),
        trial_ends_at=trial_ends_at,
    )


def _buy(user: User, sid: str = "2330", *, count: int = 1) -> list[TradeRecord]:
    return [
        TradeRecord.objects.create(
            owner=user,
            company_id=sid,
            deal_time=timezone.localdate(),
            deal_price=100,
            deal_quantity=1000,
            handling_fee=20,
        )
        for _ in range(count)
    ]


def _hold_ten_stocks(user: User) -> None:
    """Buys the ten stocks of HELD_SIDS last month, so none counts this month."""
    for sid in HELD_SIDS:
        _buy(user, sid)
    TradeRecord.objects.filter(owner=user).update(created_at=LAST_MONTH)


def _make_trade_record_request(
    user: User, sid: str, *, deal_time: str = "2026-10-21"
) -> HttpRequest:
    request = RequestFactory().post(
        "/",
        data=json.dumps(
            {
                "deal_time": deal_time,
                "sid": sid,
                "deal_price": 100,
                "deal_quantity": 1000,
                "handling_fee": 20,
            }
        ),
        content_type="application/json",
    )
    request.user = user
    return request


def _post_trade_record(
    user: User, sid: str = "2330", *, deal_time: str = "2026-10-21"
) -> JsonResponse:
    return create_trade_record(
        _make_trade_record_request(user, sid, deal_time=deal_time)
    )


def _get_usage(user: User) -> dict:
    return serialize_entitlements(user)["usage"]


def _count_trade_records(user: User, sid: str | None = None) -> int:
    records = TradeRecord.objects.filter(owner=user)
    return (records.filter(company_id=sid) if sid else records).count()


@pytest.mark.django_db
class TestMonthlyRecordQuota:
    @pytest.mark.scenario("BILL-R3.2")
    def test_records_added_during_the_trial_count_after_it_ends(
        self, user: User, monkeypatch: MonkeyPatch
    ) -> None:
        _make_trialing(user, trial_ends_at=datetime(2026, 10, 25, 10, 0, tzinfo=TAIPEI))
        _buy(user, count=25)
        _freeze_time(monkeypatch, datetime(2026, 10, 26, 10, 0, tzinfo=TAIPEI))

        response = _post_trade_record(user)

        assert response.status_code == 402
        assert json.loads(response.content) == RECORDS_QUOTA_BODY
        assert _count_trade_records(user) == 25
        assert serialize_entitlements(user)["plan"] == Plan.FREE

    @pytest.mark.scenario("BILL-R4.1")
    def test_record_added_at_the_last_minute_of_last_month_does_not_count(
        self, user: User, monkeypatch: MonkeyPatch
    ) -> None:
        """
        23:59 on 10/31 in Taiwan is 15:59 UTC, so a month counted in UTC would
        still count these records in November.
        """
        _make_unsubscribed(user)
        _freeze_time(monkeypatch, datetime(2026, 10, 31, 23, 59, tzinfo=TAIPEI))
        _buy(user, count=20)
        _freeze_time(monkeypatch, datetime(2026, 11, 1, 10, 0, tzinfo=TAIPEI))

        response = _post_trade_record(user, deal_time="2026-11-01")

        assert response.status_code == 200
        assert _count_trade_records(user) == 21
        assert _get_usage(user)["monthly_records"] == 1
        assert serialize_entitlements(user)["quota"]["monthly_records"] == 20

    @pytest.mark.scenario("BILL-R4.2")
    def test_record_dated_last_month_counts_this_month(self, user: User) -> None:
        _make_unsubscribed(user)
        _buy(user, count=19)

        response = _post_trade_record(user, deal_time="2026-09-15")

        assert response.status_code == 200
        assert _count_trade_records(user) == 20
        assert _get_usage(user)["monthly_records"] == 20

    @pytest.mark.scenario("BILL-R4.3")
    def test_deleted_record_frees_its_place_in_the_quota(self, user: User) -> None:
        _make_unsubscribed(user)
        first_record, *_ = _buy(user, count=20)
        delete_request = RequestFactory().delete("/")
        delete_request.user = user
        assert delete_trade_record(delete_request, first_record.pk).status_code == 200

        response = _post_trade_record(user)

        assert response.status_code == 200
        assert _count_trade_records(user) == 20

    @pytest.mark.scenario("BILL-R9.1")
    def test_record_over_the_monthly_quota_is_refused(self, user: User) -> None:
        _make_unsubscribed(user)
        _buy(user, count=20)

        response = _post_trade_record(user)

        assert response.status_code == 402
        assert json.loads(response.content) == RECORDS_QUOTA_BODY
        assert _count_trade_records(user) == 20

    @pytest.mark.scenario("BILL-R9.3")
    def test_monthly_quota_is_reported_before_the_holdings_quota(
        self, user: User
    ) -> None:
        _make_unsubscribed(user)
        _hold_ten_stocks(user)
        _buy(user, count=20)

        response = _post_trade_record(user, OTHER_SID)

        assert response.status_code == 402
        assert json.loads(response.content) == RECORDS_QUOTA_BODY
        assert _count_trade_records(user, OTHER_SID) == 0


@pytest.mark.django_db
class TestTradePlanQuota:
    @pytest.mark.scenario("BILL-R5.1")
    def test_eleventh_trade_plan_this_month_is_refused(self, user: User) -> None:
        _make_unsubscribed(user)
        for _ in range(10):
            TradePlan.objects.create(
                owner=user,
                company_id="2330",
                plan_type="buy",
                target_price=100,
                target_quantity=1000,
            )
        request = RequestFactory().post(
            "/",
            data=json.dumps(
                {
                    "sid": "2330",
                    "plan_type": "buy",
                    "target_price": 100,
                    "target_quantity": 1000,
                }
            ),
            content_type="application/json",
        )
        request.user = user

        response = create_trade_plan(request)

        assert response.status_code == 402
        assert json.loads(response.content) == {
            "code": "QUOTA_EXCEEDED",
            "resource": "trade_plans",
            "message": "Free 方案每月最多只能新增 10 筆買賣計畫。",
        }
        assert TradePlan.objects.filter(owner=user).count() == 10


@pytest.mark.django_db
class TestHoldingsQuota:
    @pytest.mark.scenario("BILL-R6.1")
    def test_buying_an_eleventh_stock_is_refused(self, user: User) -> None:
        _make_unsubscribed(user)
        _hold_ten_stocks(user)

        response = _post_trade_record(user, OTHER_SID)

        assert response.status_code == 402
        assert json.loads(response.content) == {
            "code": "QUOTA_EXCEEDED",
            "resource": "holdings",
            "message": "Free 方案最多只能同時持有 10 檔股票。",
        }
        assert _count_trade_records(user, OTHER_SID) == 0
        assert _get_usage(user)["holdings"] == 10
        assert _get_usage(user)["monthly_records"] == 0

    @pytest.mark.scenario("BILL-R6.2")
    def test_buying_more_of_a_held_stock_is_accepted(self, user: User) -> None:
        _make_unsubscribed(user)
        _hold_ten_stocks(user)

        response = _post_trade_record(user, "2330")

        assert response.status_code == 200
        assert _count_trade_records(user, "2330") == 2
        assert _get_usage(user)["holdings"] == 10
        assert _get_usage(user)["monthly_records"] == 1

    @pytest.mark.scenario("BILL-R8.1")
    def test_editing_a_record_to_another_stock_ignores_the_quota(
        self, user: User
    ) -> None:
        _make_unsubscribed(user)
        _hold_ten_stocks(user)
        (record,) = _buy(user, "2330")

        response = update_trade_record(
            _make_trade_record_request(user, OTHER_SID), record.pk
        )

        assert response.status_code == 200
        record.refresh_from_db()
        assert record.company_id == OTHER_SID
        assert _get_usage(user)["holdings"] == 11


@pytest.mark.django_db
class TestFavoritesQuota:
    @pytest.mark.scenario("BILL-R7.1")
    def test_eleventh_favorite_is_refused(self, user: User) -> None:
        _make_unsubscribed(user)
        for sid in HELD_SIDS:
            Favorite.objects.create(owner=user, company_id=sid)
        request = RequestFactory().post("/")
        request.user = user

        response = _create_favorite(request, OTHER_SID)

        assert response.status_code == 402
        assert json.loads(response.content) == {
            "code": "QUOTA_EXCEEDED",
            "resource": "favorites",
            "message": "Free 方案最多只能關注 10 檔股票。",
        }
        assert not Favorite.objects.filter(owner=user, company_id=OTHER_SID).exists()
        assert Favorite.objects.filter(owner=user).count() == 10

    @pytest.mark.scenario("BILL-R8.2")
    def test_favorites_over_the_quota_stay_after_the_trial_ends(
        self, user: User, monkeypatch: MonkeyPatch
    ) -> None:
        _make_trialing(user, trial_ends_at=NOW + timedelta(days=1))
        favorite_sids = [*HELD_SIDS, *EXTRA_FAVORITE_SIDS]
        for sid in favorite_sids:
            Favorite.objects.create(owner=user, company_id=sid)
        _freeze_time(monkeypatch, NOW + timedelta(days=2))
        request = RequestFactory().get("/")
        request.user = user

        response = list_favorites(request)

        assert serialize_entitlements(user)["plan"] == Plan.FREE
        assert response.status_code == 200
        assert sorted(json.loads(response.content)["data"]) == sorted(favorite_sids)


@pytest.mark.django_db
@pytest.mark.scenario("BILL-R11.1")
def test_usage_counts_each_quota(user: User) -> None:
    _make_unsubscribed(user)
    for sid in ["2330", "2317"]:
        _buy(user, sid)
    TradeRecord.objects.filter(owner=user).update(created_at=LAST_MONTH)
    _buy(user, "2330", count=5)
    for _ in range(2):
        CashDividendRecord.objects.create(
            owner=user,
            company_id="2330",
            deal_time=timezone.localdate(),
            cash_dividend=100,
        )
    for _ in range(3):
        TradePlan.objects.create(
            owner=user,
            company_id="2330",
            plan_type="buy",
            target_price=100,
            target_quantity=1000,
        )
    for sid in ["2330", "2317", "2454", "2412"]:
        Favorite.objects.create(owner=user, company_id=sid)

    subscription = serialize_entitlements(user)

    assert subscription["plan"] == Plan.FREE
    assert subscription["usage"] == {
        "monthly_records": 7,
        "monthly_trade_plans": 3,
        "holdings": 2,
        "favorites": 4,
    }
    assert subscription["quota"] == {
        "monthly_records": 20,
        "monthly_trade_plans": 10,
        "holdings": 10,
        "favorites": 10,
    }

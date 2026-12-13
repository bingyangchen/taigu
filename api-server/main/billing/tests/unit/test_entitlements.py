import json
from datetime import datetime, timedelta

import pytest
from django.test import RequestFactory
from django.utils import timezone

from main.account.models import User
from main.billing.models import (
    BillingProfile,
    Plan,
    StandardWhitelist,
    SubscriptionStatus,
)
from main.billing.services.entitlements import (
    QuotaExceededError,
    _get_entitlements,
    assert_can_add_favorite,
    assert_can_create_cash_dividend_record,
    assert_can_create_trade_record,
    serialize_entitlements,
)
from main.billing.tests.clock import TAIPEI, freeze_time
from main.billing.tests.profiles import (
    create_paid_profile,
    create_stopped_profile,
    create_unsubscribed_profile,
)
from main.cash_dividend.models import CashDividendRecord
from main.favorite.models import Favorite
from main.favorite.views import create_or_delete_favorite
from main.market.models import Security
from main.trade_plan.models import TradePlan
from main.trade_plan.views import create_trade_plan
from main.trade_record.models import TradeRecord


@pytest.mark.django_db
class TestEntitlements:
    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market="tse", business="Semiconductor"
        )

    @pytest.mark.scenario("BILL-R2.1", "MKT-R11.1")
    def test_new_user_gets_standard_trial(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, datetime(2026, 10, 21, 10, 0, tzinfo=TAIPEI))

        entitlements = _get_entitlements(user)

        assert BillingProfile.objects.get(user=user).trial_ends_at == datetime(
            2026, 11, 21, 10, 0, tzinfo=TAIPEI
        )
        assert entitlements.plan == Plan.STANDARD
        assert entitlements.status == SubscriptionStatus.TRIALING
        assert entitlements.billing_interval == "month"
        assert entitlements.market_refresh_interval_seconds == 30
        assert entitlements.quota.monthly_records is None
        assert entitlements.usage.monthly_records == 0

        serialized = serialize_entitlements(user)
        assert serialized["quota"]["monthly_records"] is None
        assert serialized["usage"]["monthly_records"] == 0

    @pytest.mark.scenario("BILL-R2.2", "MKT-R11.2")
    def test_expired_trial_falls_back_to_free(self, user: User) -> None:
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.TRIALING,
            trial_started_at=timezone.now() - timedelta(days=40),
            trial_ends_at=timezone.now() - timedelta(minutes=1),
        )

        entitlements = _get_entitlements(user)

        assert entitlements.plan == Plan.FREE
        assert entitlements.market_refresh_interval_seconds == 600

    @pytest.mark.scenario("BILL-R1.6")
    def test_waiting_period_keeps_standard(self, user: User) -> None:
        period_ends_at = timezone.now() - timedelta(hours=1)
        create_paid_profile(user, period_ends_at=period_ends_at)

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["is_awaiting_renewal"] is True
        assert serialized["quota"]["monthly_records"] is None

    @pytest.mark.scenario("BILL-R1.1")
    def test_stopped_subscription_keeps_standard_until_period_end(
        self, user: User
    ) -> None:
        create_stopped_profile(user)

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["is_current_period_active"] is True
        assert serialized["quota"]["monthly_records"] is None

    @pytest.mark.scenario("BILL-R12.8", "BILL-R24.1")
    def test_stopped_subscription_is_free_once_period_ends(self, user: User) -> None:
        """
        The daily job has not yet marked the subscription canceled, so the plan
        must already follow the period end, or the user would keep Standard and
        could not subscribe again until the job runs.
        """
        create_stopped_profile(
            user, period_ends_at=timezone.now() - timedelta(minutes=1)
        )

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.FREE
        assert serialized["status"] == SubscriptionStatus.ACTIVE
        assert serialized["is_current_period_active"] is False
        assert serialized["is_awaiting_renewal"] is False

    @pytest.mark.scenario("BILL-R3.1")
    def test_free_record_monthly_quota_counts_trade_and_dividend(
        self, user: User, security: Security
    ) -> None:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        for index in range(10):
            TradeRecord.objects.create(
                owner=user,
                security=security,
                deal_time=timezone.localdate(),
                deal_price=100 + index,
                deal_quantity=1000,
                handling_fee=1,
            )
            CashDividendRecord.objects.create(
                owner=user,
                security=security,
                deal_time=timezone.localdate(),
                cash_dividend=1,
            )

        with pytest.raises(QuotaExceededError):
            assert_can_create_trade_record(user)
        with pytest.raises(QuotaExceededError):
            assert_can_create_cash_dividend_record(user)

    @pytest.mark.scenario("FAV-R3.1")
    def test_free_favorite_quota_allows_existing_favorite(
        self, user: User, security: Security
    ) -> None:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        Favorite.objects.create(owner=user, security=security)
        for index in range(9):
            other_security = Security.objects.create(
                id=f"9{index:03d}", name=f"Other {index}"
            )
            Favorite.objects.create(owner=user, security=other_security)

        assert_can_add_favorite(user, security.pk)


@pytest.mark.django_db
class TestStandardWhitelistEntitlements:
    @pytest.fixture
    def user(self, user: User) -> User:
        StandardWhitelist.objects.create(user=user)
        return user

    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market="tse", business="Semiconductor"
        )

    @pytest.mark.scenario("BILL-R1.3")
    def test_whitelisted_user_adds_favorite_after_trial_ends(
        self, user: User, security: Security
    ) -> None:
        create_unsubscribed_profile(user)
        for index in range(10):
            other_security = Security.objects.create(
                id=f"9{index:03d}", name=f"Other {index}"
            )
            Favorite.objects.create(owner=user, security=other_security)
        request = RequestFactory().post("/")
        request.user = user

        response = create_or_delete_favorite(request, security.pk)

        assert response.status_code == 200
        assert Favorite.objects.filter(owner=user, security=security).exists()

    @pytest.mark.scenario("BILL-R1.5")
    def test_whitelisted_user_creates_trade_plan_after_stopped_period_ends(
        self, user: User, security: Security
    ) -> None:
        create_stopped_profile(
            user, period_ends_at=timezone.now() - timedelta(minutes=1)
        )
        for _ in range(10):
            TradePlan.objects.create(
                owner=user,
                security=security,
                plan_type="buy",
                target_price=100,
                target_quantity=1000,
            )
        request = RequestFactory().post(
            "/",
            data=json.dumps(
                {
                    "sid": security.pk,
                    "plan_type": "buy",
                    "target_price": 100,
                    "target_quantity": 1000,
                }
            ),
            content_type="application/json",
        )
        request.user = user

        response = create_trade_plan(request)

        assert response.status_code == 200
        assert TradePlan.objects.filter(owner=user).count() == 11

    @pytest.mark.scenario("BILL-R10.3")
    def test_whitelisted_unsubscribed_user_is_standard(self, user: User) -> None:
        period_ends_at = timezone.now() - timedelta(days=33)
        BillingProfile.objects.create(
            user=user,
            plan=Plan.FREE,
            subscription_status=SubscriptionStatus.CANCELED,
            current_period_started_at=period_ends_at - timedelta(days=31),
            current_period_ends_at=period_ends_at,
        )

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["status"] == SubscriptionStatus.CANCELED
        assert serialized["is_whitelisted"] is True
        assert serialized["is_current_period_active"] is False

    @pytest.mark.scenario("BILL-R10.4")
    def test_whitelisted_trialing_user_is_standard(self, user: User) -> None:
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.TRIALING,
            trial_started_at=timezone.now(),
            trial_ends_at=timezone.now() + timedelta(days=31),
        )

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["status"] == SubscriptionStatus.TRIALING
        assert serialized["is_whitelisted"] is True

    @pytest.mark.scenario("BILL-R10.6")
    def test_whitelisted_user_who_stopped_auto_renewal_is_standard(
        self, user: User
    ) -> None:
        create_stopped_profile(user)

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["is_whitelisted"] is True
        assert serialized["is_current_period_active"] is True
        assert serialized["cancel_at_period_end"] is True

    @pytest.mark.scenario("BILL-R10.10")
    def test_whitelisted_user_in_waiting_period_is_standard(self, user: User) -> None:
        period_ends_at = timezone.now() - timedelta(hours=1)
        create_paid_profile(user, period_ends_at=period_ends_at)

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["is_whitelisted"] is True
        assert serialized["is_current_period_active"] is False
        assert serialized["is_awaiting_renewal"] is True

    @pytest.mark.parametrize(
        ("period_ends_in", "expected"),
        [(timedelta(days=28), True), (-timedelta(minutes=1), False)],
    )
    def test_current_period_active_follows_period_end_for_whitelisted_user(
        self, user: User, period_ends_in: timedelta, expected: bool
    ) -> None:
        """
        A whitelisted user's plan is Standard whether or not the period has ended,
        so the plan page relies on this field to decide whether to show the paid
        layout and the stop-auto-renewal button.
        """
        period_ends_at = timezone.now() + period_ends_in
        create_paid_profile(user, period_ends_at=period_ends_at)

        serialized = serialize_entitlements(user)

        assert serialized["plan"] == Plan.STANDARD
        assert serialized["is_current_period_active"] is expected

import threading
import time
from datetime import datetime, timedelta
from io import StringIO
from typing import Any

import pytest
import requests
from django.core.management import call_command
from django.db import connection
from django.utils import timezone

from main.account import OAuthOrganization
from main.account.models import User
from main.billing.models import (
    BillingInterval,
    BillingProfile,
    PaymentStatus,
    Plan,
    StandardWhitelist,
    SubscriptionPayment,
    SubscriptionStatus,
)
from main.billing.services import subscription as subscription_service
from main.billing.services.ecpay import EcpayPaymentOutcome, EcpayPaymentResult
from main.billing.services.entitlements import serialize_entitlements
from main.billing.services.subscription import (
    STALE_PAYMENT_FAILURE_MESSAGE,
    STANDARD_PRICES,
    SUPERSEDED_PAYMENT_FAILURE_MESSAGE,
    SubscriptionPaymentNotChargeableError,
    SubscriptionPaymentValidationError,
    _settle_renewal,
    create_subscription_checkout,
    expire_stale_pending_payments,
    process_period_payment_callback,
    reconcile_due_billing_profiles,
    record_payment_result,
    stop_auto_renewal,
)
from main.billing.tests.ecpay_stage import STAGE_ECPAY_CONFIG
from main.billing.tests.profiles import (
    create_stopped_profile,
    create_trialing_profile,
    create_unsubscribed_profile,
)
from main.billing.tests.unit.fake_ecpay import (
    ORDER_DISABLED_RTN_CODE,
    TERMINATION_FAILED_RTN_CODE,
    FakeEcpay,
)
from main.core.tests.clock import TAIPEI, freeze_time


class FakeEcpayClient:
    def __init__(self) -> None:
        self.calls = 0

    def build_aio_periodic_checkout_form(self, **kwargs: Any) -> dict:
        self.calls += 1
        return {
            "action_url": "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5",
            "params": {
                "MerchantTradeNo": kwargs["merchant_trade_no"],
                "TotalAmount": kwargs["amount"],
            },
        }


def _taipei_time(*args: int) -> datetime:
    return datetime(*args, tzinfo=TAIPEI)


def _make_paid_result(
    payment: SubscriptionPayment,
    *,
    paid_at: datetime | None = None,
    merchant_id: str = STAGE_ECPAY_CONFIG.merchant_id,
    trade_no: str | None = None,
    amount: int | None = None,
) -> EcpayPaymentResult:
    """A paid result as ECPay would send it, paid when the payment was created."""
    return EcpayPaymentResult(
        merchant_id=merchant_id,
        merchant_trade_no=payment.provider_request_id,
        outcome=EcpayPaymentOutcome.PAID,
        message="Succeeded",
        trade_no=trade_no or f"T{payment.provider_request_id}",
        amount=str(amount or payment.amount),
        payment_date=timezone.localtime(paid_at or payment.created_at).strftime(
            "%Y/%m/%d %H:%M:%S"
        ),
        raw={},
    )


def _make_failed_result(
    payment: SubscriptionPayment,
    outcome: EcpayPaymentOutcome = EcpayPaymentOutcome.FAILED,
) -> EcpayPaymentResult:
    return EcpayPaymentResult(
        merchant_id=STAGE_ECPAY_CONFIG.merchant_id,
        merchant_trade_no=payment.provider_request_id,
        outcome=outcome,
        message="Failed",
        trade_no=None,
        amount=str(payment.amount),
        payment_date=None,
        raw={},
    )


def _record(result: EcpayPaymentResult) -> None:
    record_payment_result(result, expected_merchant_id=STAGE_ECPAY_CONFIG.merchant_id)


def _create_checkout(
    user: User, *, interval: BillingInterval = BillingInterval.MONTH
) -> SubscriptionPayment:
    return SubscriptionPayment.objects.create(
        user=user,
        provider_request_id=f"S{SubscriptionPayment.objects.count() + 1}",
        billing_interval=interval,
        amount=STANDARD_PRICES[interval],
    )


def _make_period_callback(
    order: SubscriptionPayment,
    *,
    total_success_times: int,
    gwsr: str,
    rtn_code: int = 1,
) -> dict:
    return {
        "MerchantTradeNo": order.provider_subscription_id,
        "RtnCode": rtn_code,
        "RtnMsg": "fake",
        "Gwsr": gwsr,
        "Amount": order.amount,
        "TotalSuccessTimes": total_success_times,
    }


def _pay(
    user: User,
    monkeypatch: pytest.MonkeyPatch,
    *,
    paid_at: datetime,
    interval: BillingInterval = BillingInterval.MONTH,
    trade_no: str = "S1",
) -> SubscriptionPayment:
    freeze_time(monkeypatch, paid_at)
    payment = SubscriptionPayment.objects.create(
        user=user,
        provider_request_id=trade_no,
        billing_interval=interval,
        amount=STANDARD_PRICES[interval],
    )
    _record(_make_paid_result(payment))
    payment.refresh_from_db()
    return payment


def _subscribe(
    user: User,
    ecpay: FakeEcpay,
    monkeypatch: pytest.MonkeyPatch,
    *,
    paid_at: datetime,
    interval: BillingInterval = BillingInterval.MONTH,
    trade_no: str = "S1",
) -> SubscriptionPayment:
    payment = _pay(
        user, monkeypatch, paid_at=paid_at, interval=interval, trade_no=trade_no
    )
    ecpay.add_charge(
        trade_no,
        gwsr="1001",
        process_date=paid_at.strftime("%Y/%m/%d %H:%M:%S"),
        amount=payment.amount,
    )
    return payment


def _get_profile(user: User) -> BillingProfile:
    return BillingProfile.objects.get(user=user)


@pytest.mark.django_db
class TestPeriodEnd:
    @pytest.mark.scenario("BILL-R14.1")
    def test_payment_during_trial_starts_period_at_payment(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.TRIALING,
            trial_started_at=_taipei_time(2026, 10, 15, 10, 0),
            trial_ends_at=_taipei_time(2026, 11, 15, 10, 0),
        )

        _pay(user, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))

        profile = _get_profile(user)
        subscription = serialize_entitlements(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)
        assert subscription["plan"] == Plan.STANDARD
        assert subscription["billing_interval"] == BillingInterval.MONTH
        assert subscription["is_current_period_active"] is True
        assert subscription["cancel_at_period_end"] is False

    @pytest.mark.scenario("BILL-R14.2")
    def test_month_end_payment_ends_on_last_day_of_next_month(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _pay(user, monkeypatch, paid_at=_taipei_time(2024, 1, 31, 10, 0))

        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2024, 2, 29, 10, 0
        )

    @pytest.mark.scenario("BILL-R14.4")
    def test_period_is_counted_in_taiwan_time(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Counted in UTC, a payment at 05:00 on the 31st falls on the 30th, so the period
        would end on 12/1 instead of on ECPay's charge day, 11/30.
        """
        _pay(user, monkeypatch, paid_at=_taipei_time(2026, 10, 31, 5, 0))

        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2026, 11, 30, 5, 0
        )

    @pytest.mark.scenario("BILL-R14.5")
    def test_yearly_payment_on_leap_day(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _pay(
            user,
            monkeypatch,
            paid_at=_taipei_time(2028, 2, 29, 10, 0),
            interval=BillingInterval.YEAR,
        )

        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2029, 2, 28, 10, 0
        )

    @pytest.mark.scenario("BILL-R14.6")
    def test_repeated_success_callback_keeps_period(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        payment = _pay(user, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 10))

        _record(_make_paid_result(payment))

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)
        assert ecpay.terminated_trade_nos == []

    @pytest.mark.scenario("BILL-R14.7")
    def test_period_starts_at_ecpay_payment_date(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 9, 58))
        payment = _create_checkout(user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 20))

        _record(_make_paid_result(payment, paid_at=_taipei_time(2026, 10, 21, 10, 0)))

        payment.refresh_from_db()
        assert payment.paid_at == _taipei_time(2026, 10, 21, 10, 0)
        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2026, 11, 21, 10, 0
        )

    @pytest.mark.scenario("BILL-R15.2")
    def test_failure_callback_after_success_keeps_payment_paid(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        payment = _pay(user, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))

        _record(_make_failed_result(payment))

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PAID
        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE


@pytest.mark.django_db
class TestPeriodCharge:
    @pytest.mark.scenario("BILL-R20.1")
    def test_charge_before_period_end_extends_period(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0)
        )
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 1, 0))

        process_period_payment_callback(
            _make_period_callback(order, total_success_times=2, gwsr="1002")
        )

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)

    @pytest.mark.scenario("BILL-R20.3")
    def test_second_period_after_month_end_payment(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        Counted from the end of February, the third period would end on 3/29, two
        days before ECPay's charge day, 3/31.
        """
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2024, 1, 31, 10, 0)
        )
        freeze_time(monkeypatch, _taipei_time(2024, 2, 29, 1, 0))

        process_period_payment_callback(
            _make_period_callback(order, total_success_times=2, gwsr="1002")
        )

        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2024, 3, 31, 10, 0
        )

    @pytest.mark.scenario("BILL-R20.4")
    def test_charge_in_waiting_period_extends_period(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0)
        )
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 20, 0))

        process_period_payment_callback(
            _make_period_callback(order, total_success_times=2, gwsr="1002")
        )

        profile = _get_profile(user)
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)
        assert serialize_entitlements(user)["is_awaiting_renewal"] is False

    @pytest.mark.scenario("BILL-R20.5")
    def test_callback_after_query_recorded_the_charge_keeps_period(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        ECPay can still deliver a charge's callback after the daily reconciliation
        recorded the charge from its query; extending again would give the user a
        period they did not pay for.
        """
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0)
        )
        ecpay.add_charge("S1", gwsr="1002", process_date="2026/10/20 01:00:00")
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))
        reconcile_due_billing_profiles()
        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2026, 11, 20, 10, 0
        )

        process_period_payment_callback(
            _make_period_callback(order, total_success_times=2, gwsr="1002")
        )

        assert _get_profile(user).current_period_ends_at == _taipei_time(
            2026, 11, 20, 10, 0
        )

    @pytest.mark.scenario("BILL-R21.1")
    def test_failed_charge_only_records_failure(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0)
        )
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 1, 0))

        process_period_payment_callback(
            _make_period_callback(order, total_success_times=1, gwsr="1002", rtn_code=0)
        )

        profile = _get_profile(user)
        order.refresh_from_db()
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 10, 21, 10, 0)
        assert serialize_entitlements(user)["plan"] == Plan.STANDARD
        assert order.status == PaymentStatus.PAID
        assert SubscriptionPayment.objects.filter(
            user=user, status=PaymentStatus.FAILED
        ).exists()

    @pytest.mark.scenario("BILL-R26.2")
    def test_whitelisted_user_charge_extends_period(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0)
        )
        StandardWhitelist.objects.create(user=user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 11, 0))

        process_period_payment_callback(
            _make_period_callback(order, total_success_times=2, gwsr="1002")
        )

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)


@pytest.mark.django_db
class TestRenewalSettlement:
    @pytest.mark.scenario("BILL-R22.1")
    def test_period_ending_today_waits(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 0, 30))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 10, 21, 0, 30)
        assert serialize_entitlements(user)["is_awaiting_renewal"] is True
        assert ecpay.queried_trade_nos == []

    @pytest.mark.scenario("BILL-R22.2", "BILL-R10.11")
    def test_unpaid_period_ends_subscription(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 23, 59))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        profile = _get_profile(user)
        subscription = serialize_entitlements(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert profile.subscription_status == SubscriptionStatus.CANCELED
        assert subscription["plan"] == Plan.FREE
        assert subscription["ended_by_failed_renewal"] is True

    @pytest.mark.scenario("BILL-R22.3")
    def test_unnotified_charge_extends_period(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        ecpay.add_charge("S1", gwsr="1002", process_date="2026/10/20 01:00:00")
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 20, 10, 0)
        assert ecpay.terminated_trade_nos == []
        assert (
            SubscriptionPayment.objects.get(
                provider_request_id="S1P2"
            ).provider_transaction_id
            == "1002"
        )
        assert _get_subscription_log_levels(caplog) == ["ERROR"]

    @pytest.mark.scenario("BILL-R22.4")
    def test_query_timeout_keeps_waiting_until_next_run(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        ecpay.trade_no_to_query_error["S1"] = requests.Timeout()
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        subscription = serialize_entitlements(user)
        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE
        assert subscription["is_awaiting_renewal"] is True
        assert subscription["plan"] == Plan.STANDARD

        freeze_time(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))
        reconcile_due_billing_profiles()

        assert ecpay.queried_trade_nos == ["S1", "S1"]

    def test_renewal_unsettled_for_three_days_logs_an_error(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        ecpay.trade_no_to_query_error["S1"] = requests.Timeout()

        for day in (21, 22, 23, 24):
            freeze_time(monkeypatch, _taipei_time(2026, 10, day, 3, 40))
            reconcile_due_billing_profiles()

        assert _get_subscription_log_levels(caplog) == ["WARNING"] * 3 + ["ERROR"]

    @pytest.mark.scenario("BILL-R22.5")
    def test_failed_termination_keeps_waiting(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        ecpay.termination_rtn_code = TERMINATION_FAILED_RTN_CODE
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        subscription = serialize_entitlements(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE
        assert subscription["is_awaiting_renewal"] is True
        assert subscription["plan"] == Plan.STANDARD

    @pytest.mark.scenario("BILL-R22.6")
    def test_whitelisted_user_unpaid_period_ends_subscription(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        StandardWhitelist.objects.create(user=user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        subscription = serialize_entitlements(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED
        assert subscription["plan"] == Plan.STANDARD
        assert subscription["is_whitelisted"] is True

    @pytest.mark.scenario("BILL-R22.7")
    def test_order_ecpay_already_terminated_counts_as_terminated(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        ecpay.termination_rtn_code = ORDER_DISABLED_RTN_CODE
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED

    def test_ecpay_error_on_one_subscription_does_not_stop_others(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        other_user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="other-oauth-id",
            email="other@example.com",
            username="Other User",
        )
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        _subscribe(
            other_user,
            ecpay,
            monkeypatch,
            paid_at=_taipei_time(2026, 9, 20, 11, 0),
            trade_no="S2",
        )
        ecpay.trade_no_to_query_error["S1"] = requests.ConnectionError()
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))

        reconcile_due_billing_profiles()

        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE
        assert _get_profile(other_user).subscription_status == (
            SubscriptionStatus.CANCELED
        )

    def test_subscription_without_initial_payment_is_left_waiting(
        self, user: User, ecpay: FakeEcpay
    ) -> None:
        """
        Without its initial payment the backend cannot tell which ECPay order to
        query or terminate, and ending the subscription would leave ECPay charging.
        """
        period_ends_at = _taipei_time(2026, 10, 20, 10, 0)
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.ACTIVE,
            billing_interval=BillingInterval.MONTH,
            current_period_started_at=period_ends_at - timedelta(days=30),
            current_period_ends_at=period_ends_at,
        )

        reconcile_due_billing_profiles(now=_taipei_time(2026, 10, 21, 3, 40))

        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE
        assert ecpay.queried_trade_nos == []
        assert ecpay.terminated_trade_nos == []

    def test_charge_recorded_during_termination_keeps_paid_period(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        The callback of this period's charge can arrive between the query and the
        termination. The user has paid for the period, but the terminated order will
        not charge again, so the subscription must end with that period.
        """
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0)
        )
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))
        ecpay.before_termination = lambda: process_period_payment_callback(
            _make_period_callback(order, total_success_times=2, gwsr="1002")
        )

        reconcile_due_billing_profiles()

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 20, 10, 0)
        assert profile.cancel_at_period_end is True

    def test_charge_recorded_under_another_key_counts_as_recorded(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A callback without TotalSuccessTimes keys the charge by its Gwsr. The query
        must still see that charge as recorded, or every daily run would try to
        record it again and fail on the duplicate transaction number.
        """
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0)
        )
        ecpay.add_charge("S1", gwsr="1002", process_date="2026/10/20 01:00:00")
        callback = _make_period_callback(order, total_success_times=2, gwsr="1002")
        del callback["TotalSuccessTimes"]
        freeze_time(monkeypatch, _taipei_time(2026, 10, 20, 1, 0))
        process_period_payment_callback(callback)
        freeze_time(monkeypatch, _taipei_time(2026, 11, 21, 3, 40))

        reconcile_due_billing_profiles()

        assert ecpay.terminated_trade_nos == ["S1"]
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED

    def test_profile_that_left_the_waiting_period_is_not_settled(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        The daily job lists the waiting subscriptions before settling them one by
        one, so a subscription can leave the waiting period in between, and its
        ECPay order must then be left alone.
        """
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        profile = _get_profile(user)
        BillingProfile.objects.filter(pk=profile.pk).update(cancel_at_period_end=True)

        _settle_renewal(profile.pk, now=_taipei_time(2026, 10, 21, 3, 40))

        assert ecpay.queried_trade_nos == []
        assert ecpay.terminated_trade_nos == []

    @pytest.mark.scenario("BILL-R23.9")
    def test_waiting_period_reports_next_period_end(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 15, 0))

        subscription = serialize_entitlements(user)

        assert subscription["is_awaiting_renewal"] is True
        assert subscription["next_period_ends_at"] == (
            _taipei_time(2026, 11, 21, 10, 0).isoformat()
        )

    @pytest.mark.scenario("BILL-R10.13")
    def test_resubscribing_clears_failed_renewal(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 3, 40))
        reconcile_due_billing_profiles()
        _subscribe(
            user,
            ecpay,
            monkeypatch,
            paid_at=_taipei_time(2026, 10, 25, 10, 0),
            trade_no="S2",
        )
        stop_auto_renewal(user)
        freeze_time(monkeypatch, _taipei_time(2026, 11, 26, 3, 40))

        reconcile_due_billing_profiles()

        subscription = serialize_entitlements(user)
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED
        assert subscription["plan"] == Plan.FREE
        assert subscription["ended_by_failed_renewal"] is False

    def test_cancel_at_period_end_downgrades_without_charging(self, user: User) -> None:
        due_at = timezone.now() - timedelta(minutes=1)
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.ACTIVE,
            billing_interval=BillingInterval.MONTH,
            current_period_started_at=due_at - timedelta(days=31),
            current_period_ends_at=due_at,
            cancel_at_period_end=True,
        )

        canceled_count = reconcile_due_billing_profiles()

        profile = BillingProfile.objects.get(user=user)
        assert canceled_count == 1
        assert profile.plan == Plan.FREE
        assert profile.subscription_status == SubscriptionStatus.CANCELED

    def test_expires_stale_pending_payments(self, user: User) -> None:
        payment = SubscriptionPayment.objects.create(
            user=user,
            provider_request_id="S123",
            plan=Plan.STANDARD,
            billing_interval=BillingInterval.MONTH,
            amount=65,
            status=PaymentStatus.PENDING,
        )
        SubscriptionPayment.objects.filter(pk=payment.pk).update(
            created_at=timezone.now() - timedelta(minutes=31)
        )

        expired_count = expire_stale_pending_payments()

        payment.refresh_from_db()
        assert expired_count == 1
        assert payment.status == PaymentStatus.EXPIRED
        assert payment.failure_message == STALE_PAYMENT_FAILURE_MESSAGE


@pytest.mark.django_db
class TestStopAutoRenewal:
    @pytest.mark.scenario("BILL-R23.10")
    def test_stop_in_waiting_period_after_unnotified_charge(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0))
        ecpay.add_charge("S1", gwsr="1002", process_date="2026/10/21 01:00:00")
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 15, 0))

        stop_auto_renewal(user)

        profile = _get_profile(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.cancel_at_period_end is True
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)

    @pytest.mark.scenario("BILL-R23.11", "BILL-R10.12")
    def test_stop_in_waiting_period_without_charge(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 15, 0))

        stop_auto_renewal(user)

        subscription = serialize_entitlements(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED
        assert subscription["plan"] == Plan.FREE
        assert subscription["ended_by_failed_renewal"] is False

    @pytest.mark.scenario("BILL-R23.14")
    def test_stop_when_ecpay_already_terminated_the_order(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        ecpay.termination_rtn_code = ORDER_DISABLED_RTN_CODE
        freeze_time(monkeypatch, _taipei_time(2026, 11, 1, 10, 0))

        stop_auto_renewal(user)

        profile = _get_profile(user)
        assert profile.cancel_at_period_end is True
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)

    @pytest.mark.scenario("BILL-R23.15")
    def test_whitelisted_user_stop_in_waiting_period_without_charge(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0))
        StandardWhitelist.objects.create(user=user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 15, 0))

        stop_auto_renewal(user)

        subscription = serialize_entitlements(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED
        assert subscription["plan"] == Plan.STANDARD
        assert subscription["is_whitelisted"] is True

    def test_stop_without_initial_payment_fails(
        self, user: User, ecpay: FakeEcpay
    ) -> None:
        """
        Reporting success without terminating any ECPay order would let ECPay keep
        charging a user who stopped auto-renewal.
        """
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.ACTIVE,
            billing_interval=BillingInterval.MONTH,
            current_period_started_at=timezone.now() - timedelta(days=10),
            current_period_ends_at=timezone.now() + timedelta(days=20),
        )

        with pytest.raises(ValueError, match="no initial payment"):
            stop_auto_renewal(user)

        assert _get_profile(user).cancel_at_period_end is False
        assert ecpay.terminated_trade_nos == []

    @pytest.mark.scenario("BILL-R23.18")
    def test_stop_again_after_stopping(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        freeze_time(monkeypatch, _taipei_time(2026, 11, 1, 10, 0))
        stop_auto_renewal(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        ecpay.terminated_trade_nos.clear()

        stop_auto_renewal(user)

        profile = _get_profile(user)
        assert ecpay.terminated_trade_nos == []
        assert profile.cancel_at_period_end is True
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)


@pytest.mark.django_db
class TestPaymentWhileAutoRenewing:
    @pytest.mark.scenario("BILL-R27.1")
    def test_extra_payment_is_paid_and_its_order_terminated(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monthly = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0)
        )

        yearly = _pay(
            user,
            monkeypatch,
            paid_at=_taipei_time(2026, 10, 21, 10, 5),
            interval=BillingInterval.YEAR,
            trade_no="S2",
        )

        profile = _get_profile(user)
        assert yearly.status == PaymentStatus.PAID
        assert yearly.provider_subscription_termination_pending is False
        assert ecpay.terminated_trade_nos == ["S2"]
        assert profile.billing_interval == BillingInterval.MONTH
        assert profile.initial_payment_id == monthly.pk
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)

    @pytest.mark.scenario("BILL-R27.2")
    def test_failed_termination_is_retried_daily(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        ecpay.termination_rtn_code = TERMINATION_FAILED_RTN_CODE
        yearly = _pay(
            user,
            monkeypatch,
            paid_at=_taipei_time(2026, 10, 21, 10, 5),
            interval=BillingInterval.YEAR,
            trade_no="S2",
        )
        assert yearly.provider_subscription_termination_pending is True

        call_command("reconcile_due_billing_profiles", stdout=StringIO())

        assert ecpay.terminated_trade_nos == ["S2", "S2"]

    def test_termination_pending_for_three_days_logs_an_error(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        ecpay.termination_error = requests.Timeout()
        _pay(
            user,
            monkeypatch,
            paid_at=_taipei_time(2026, 10, 21, 10, 5),
            interval=BillingInterval.YEAR,
            trade_no="S2",
        )
        caplog.clear()

        for day in (22, 23, 24, 25):
            _run_daily_processing(monkeypatch, _taipei_time(2026, 10, day, 3, 40))

        assert _get_subscription_log_levels(caplog) == ["WARNING"] * 3 + ["ERROR"]

    @pytest.mark.scenario("BILL-R27.3")
    def test_retry_stops_once_ecpay_reports_order_terminated(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        ecpay.termination_rtn_code = TERMINATION_FAILED_RTN_CODE
        _pay(
            user,
            monkeypatch,
            paid_at=_taipei_time(2026, 10, 21, 10, 5),
            interval=BillingInterval.YEAR,
            trade_no="S2",
        )
        ecpay.termination_rtn_code = ORDER_DISABLED_RTN_CODE
        call_command("reconcile_due_billing_profiles", stdout=StringIO())
        assert ecpay.terminated_trade_nos == ["S2", "S2"]
        ecpay.terminated_trade_nos.clear()

        call_command("reconcile_due_billing_profiles", stdout=StringIO())

        assert ecpay.terminated_trade_nos == []

    @pytest.mark.scenario("BILL-R27.4")
    def test_stop_terminates_the_subscriptions_own_order(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 10, 21, 10, 0))
        _pay(
            user,
            monkeypatch,
            paid_at=_taipei_time(2026, 10, 21, 10, 5),
            interval=BillingInterval.YEAR,
            trade_no="S2",
        )
        ecpay.terminated_trade_nos.clear()

        stop_auto_renewal(user)

        profile = _get_profile(user)
        assert ecpay.terminated_trade_nos == ["S1"]
        assert profile.cancel_at_period_end is True
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)


@pytest.mark.django_db
class TestSubscriptionPaymentLifecycle:
    @pytest.mark.scenario("BILL-R17.1")
    def test_replaces_existing_pending_payment_with_new_checkout(
        self, user: User
    ) -> None:
        existing_payment = SubscriptionPayment.objects.create(
            user=user,
            provider_request_id="S123",
            plan=Plan.STANDARD,
            billing_interval=BillingInterval.MONTH,
            amount=65,
            status=PaymentStatus.PENDING,
            raw_response={
                "action_url": "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5",
                "params": {"MerchantTradeNo": "S123", "TotalAmount": 65},
            },
        )
        client = FakeEcpayClient()

        checkout = create_subscription_checkout(
            user=user, interval=BillingInterval.MONTH, client=client
        )
        existing_payment.refresh_from_db()
        new_payment = SubscriptionPayment.objects.get(
            provider_request_id=checkout["params"]["MerchantTradeNo"]
        )

        assert (
            checkout["params"]["MerchantTradeNo"]
            != existing_payment.provider_request_id
        )
        assert existing_payment.status == PaymentStatus.EXPIRED
        assert existing_payment.failure_message == SUPERSEDED_PAYMENT_FAILURE_MESSAGE
        assert new_payment.status == PaymentStatus.PENDING
        assert client.calls == 1
        assert (
            SubscriptionPayment.objects.filter(
                user=user, status=PaymentStatus.PENDING
            ).count()
            == 1
        )

    @pytest.mark.scenario("BILL-R18.1")
    def test_active_subscription_cannot_be_started_again(self, user: User) -> None:
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.ACTIVE,
            billing_interval=BillingInterval.MONTH,
            current_period_started_at=timezone.now() - timedelta(days=1),
            current_period_ends_at=timezone.now() + timedelta(days=29),
        )
        client = FakeEcpayClient()

        with pytest.raises(
            SubscriptionPaymentNotChargeableError,
            match="Subscription is already active",
        ):
            create_subscription_checkout(
                user=user, interval=BillingInterval.MONTH, client=client
            )

        assert client.calls == 0
        assert not SubscriptionPayment.objects.filter(user=user).exists()

    @pytest.mark.scenario("BILL-R18.3")
    def test_whitelisted_user_cannot_start_subscription(self, user: User) -> None:
        create_unsubscribed_profile(user)
        StandardWhitelist.objects.create(user=user)
        client = FakeEcpayClient()

        with pytest.raises(
            SubscriptionPaymentNotChargeableError,
            match="User is on the Standard whitelist",
        ):
            create_subscription_checkout(
                user=user, interval=BillingInterval.MONTH, client=client
            )

        assert client.calls == 0
        assert not SubscriptionPayment.objects.filter(user=user).exists()

    @pytest.mark.scenario("BILL-R18.4")
    def test_subscription_in_waiting_period_cannot_be_started_again(
        self, user: User
    ) -> None:
        BillingProfile.objects.create(
            user=user,
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.ACTIVE,
            billing_interval=BillingInterval.MONTH,
            current_period_started_at=timezone.now() - timedelta(days=31),
            current_period_ends_at=timezone.now() - timedelta(hours=1),
        )
        client = FakeEcpayClient()

        with pytest.raises(SubscriptionPaymentNotChargeableError):
            create_subscription_checkout(
                user=user, interval=BillingInterval.MONTH, client=client
            )

        assert client.calls == 0
        assert not SubscriptionPayment.objects.filter(user=user).exists()

    @pytest.mark.scenario("BILL-R17.1")
    def test_expires_stale_pending_payment_before_creating_new_payment(
        self, user: User
    ) -> None:
        stale_payment = SubscriptionPayment.objects.create(
            user=user,
            provider_request_id="S123",
            plan=Plan.STANDARD,
            billing_interval=BillingInterval.MONTH,
            amount=65,
            status=PaymentStatus.PENDING,
        )
        SubscriptionPayment.objects.filter(pk=stale_payment.pk).update(
            created_at=timezone.now() - timedelta(minutes=31)
        )
        client = FakeEcpayClient()

        checkout = create_subscription_checkout(
            user=user, interval=BillingInterval.MONTH, client=client
        )

        stale_payment.refresh_from_db()
        payment = SubscriptionPayment.objects.get(
            provider_request_id=checkout["params"]["MerchantTradeNo"]
        )
        assert stale_payment.status == PaymentStatus.EXPIRED
        assert payment.pk != stale_payment.pk
        assert payment.status == PaymentStatus.PENDING
        assert client.calls == 1

    @pytest.mark.scenario("BILL-R14.3")
    def test_late_success_callback_can_mark_expired_payment_paid(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 0))
        payment = _create_checkout(user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 31))
        assert expire_stale_pending_payments() == 1
        payment.refresh_from_db()
        assert payment.status == PaymentStatus.EXPIRED

        _record(_make_paid_result(payment, paid_at=timezone.now()))

        payment.refresh_from_db()
        profile = _get_profile(user)
        assert payment.status == PaymentStatus.PAID
        assert payment.provider_transaction_id == f"T{payment.provider_request_id}"
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.initial_payment == payment
        assert serialize_entitlements(user)["plan"] == Plan.STANDARD

    @pytest.mark.scenario("BILL-R15.1")
    def test_failed_payment_leaves_user_unsubscribed(self, user: User) -> None:
        create_unsubscribed_profile(user)
        payment = _create_checkout(user)

        _record(_make_failed_result(payment))

        payment.refresh_from_db()
        profile = _get_profile(user)
        assert payment.status == PaymentStatus.FAILED
        assert profile.subscription_status == SubscriptionStatus.CANCELED
        assert serialize_entitlements(user)["plan"] == Plan.FREE

    @pytest.mark.scenario("BILL-R15.3")
    def test_success_after_failure_marks_payment_paid(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 9, 55))
        create_trialing_profile(user, trial_ends_at=_taipei_time(2026, 11, 15, 10, 0))
        payment = _create_checkout(user)
        _record(_make_failed_result(payment))
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 1))

        _record(_make_paid_result(payment, paid_at=_taipei_time(2026, 10, 21, 10, 0)))

        payment.refresh_from_db()
        profile = _get_profile(user)
        assert payment.status == PaymentStatus.PAID
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)

    @pytest.mark.scenario("BILL-R18.2")
    def test_stopped_subscription_cannot_be_started_again(self, user: User) -> None:
        create_stopped_profile(user)
        client = FakeEcpayClient()

        with pytest.raises(
            SubscriptionPaymentNotChargeableError,
            match="Subscription is already active",
        ):
            create_subscription_checkout(
                user=user, interval=BillingInterval.MONTH, client=client
            )

        assert client.calls == 0
        assert not SubscriptionPayment.objects.filter(user=user).exists()

    @pytest.mark.scenario("BILL-R16.3")
    def test_success_callback_rejects_amount_mismatch(self, user: User) -> None:
        payment = _create_checkout(user)

        with pytest.raises(
            SubscriptionPaymentValidationError, match="Payment amount mismatch"
        ):
            _record(_make_paid_result(payment, amount=700))

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING

    @pytest.mark.scenario("BILL-R16.2")
    def test_success_callback_rejects_merchant_mismatch(self, user: User) -> None:
        payment = _create_checkout(user)

        with pytest.raises(
            SubscriptionPaymentValidationError, match="Payment merchant id mismatch"
        ):
            _record(_make_paid_result(payment, merchant_id="unexpected-merchant"))

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING

    @pytest.mark.scenario("BILL-R16.4")
    def test_success_callback_rejects_duplicate_provider_transaction_id(
        self, user: User
    ) -> None:
        SubscriptionPayment.objects.create(
            user=user,
            provider_request_id="S122",
            provider_subscription_id="S122",
            provider_transaction_id="ecpay-trade-no",
            plan=Plan.STANDARD,
            billing_interval=BillingInterval.MONTH,
            amount=65,
            status=PaymentStatus.PAID,
            paid_at=timezone.now(),
        )
        payment = _create_checkout(user)

        with pytest.raises(
            SubscriptionPaymentValidationError,
            match="Payment provider transaction id already used",
        ):
            _record(_make_paid_result(payment, trade_no="ecpay-trade-no"))

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING

    @pytest.mark.scenario("BILL-R16.5")
    def test_rejects_payment_date_over_five_minutes_after_now(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_unsubscribed_profile(user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 0))
        payment = _create_checkout(user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 10))

        with pytest.raises(
            SubscriptionPaymentValidationError, match="Payment date is out of range"
        ):
            _record(
                _make_paid_result(payment, paid_at=_taipei_time(2026, 10, 21, 10, 20))
            )

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED

    @pytest.mark.scenario("BILL-R16.6")
    def test_accepts_payment_date_within_five_minutes_after_now(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_unsubscribed_profile(user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 0))
        payment = _create_checkout(user)
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 10))

        _record(_make_paid_result(payment, paid_at=_taipei_time(2026, 10, 21, 10, 13)))

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 13)

    def test_rejects_payment_date_over_five_minutes_before_creation(
        self, user: User, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 0))
        payment = _create_checkout(user)

        with pytest.raises(
            SubscriptionPaymentValidationError, match="Payment date is out of range"
        ):
            _record(
                _make_paid_result(payment, paid_at=_taipei_time(2026, 10, 21, 9, 54))
            )

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING

    def test_rejects_paid_result_without_payment_date(self, user: User) -> None:
        payment = _create_checkout(user)
        result = _make_paid_result(payment)

        with pytest.raises(
            SubscriptionPaymentValidationError, match="Payment date missing"
        ):
            _record(EcpayPaymentResult(**{**result.__dict__, "payment_date": None}))

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING


def _run_daily_processing(monkeypatch: pytest.MonkeyPatch, now: datetime) -> None:
    freeze_time(monkeypatch, now)
    call_command("reconcile_due_billing_profiles", stdout=StringIO())


def _get_subscription_log_levels(caplog: pytest.LogCaptureFixture) -> list[str]:
    return [
        record.levelname
        for record in caplog.records
        if record.name == subscription_service.__name__
    ]


def _create_checkout_at(
    user: User, monkeypatch: pytest.MonkeyPatch, created_at: datetime
) -> SubscriptionPayment:
    """A checkout whose result the backend never learned, as BILL-R17.1 leaves it."""
    SubscriptionPayment.objects.filter(user=user, status=PaymentStatus.PENDING).update(
        status=PaymentStatus.EXPIRED
    )
    freeze_time(monkeypatch, created_at)
    return _create_checkout(user)


@pytest.mark.django_db
class TestUnpaidCheckoutQuery:
    @pytest.mark.scenario("BILL-R29.1")
    def test_paid_checkout_the_backend_missed_starts_subscription(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        create_trialing_profile(user, trial_ends_at=_taipei_time(2026, 11, 15, 10, 0))
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 9, 58)
        )
        ecpay.add_trade(
            payment.provider_request_id,
            trade_status="1",
            payment_date="2026/10/21 10:00:00",
        )

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        profile = _get_profile(user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.initial_payment_id == payment.pk
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 0)
        assert _get_subscription_log_levels(caplog) == ["ERROR"]

    @pytest.mark.scenario("BILL-R29.2")
    def test_paid_checkout_found_while_another_payment_renews(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_trialing_profile(user, trial_ends_at=_taipei_time(2026, 11, 15, 10, 0))
        missed = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 9, 58)
        )
        ecpay.add_trade(
            missed.provider_request_id,
            trade_status="1",
            payment_date="2026/10/21 10:00:00",
        )
        latest = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 10, 28)
        )
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 30))
        _record(_make_paid_result(latest, paid_at=_taipei_time(2026, 10, 21, 10, 30)))

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        missed.refresh_from_db()
        profile = _get_profile(user)
        assert missed.status == PaymentStatus.PAID
        assert ecpay.terminated_trade_nos == [missed.provider_request_id]
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.cancel_at_period_end is False
        assert profile.initial_payment_id == latest.pk
        assert profile.billing_interval == BillingInterval.MONTH
        assert profile.current_period_ends_at == _taipei_time(2026, 11, 21, 10, 30)

    @pytest.mark.scenario("BILL-R29.3")
    def test_opened_but_unpaid_checkout_stays_unpaid(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        create_trialing_profile(user, trial_ends_at=_taipei_time(2026, 11, 15, 10, 0))
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 10, 0)
        )
        ecpay.add_trade(payment.provider_request_id, trade_status="0")

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        payment.refresh_from_db()
        assert ecpay.trade_info_queried_trade_nos == [payment.provider_request_id]
        assert _get_subscription_log_levels(caplog) == []
        assert payment.status == PaymentStatus.EXPIRED
        assert _get_profile(user).subscription_status == SubscriptionStatus.TRIALING

    @pytest.mark.scenario("BILL-R29.4")
    def test_timed_out_query_is_retried_the_next_day(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        create_trialing_profile(user, trial_ends_at=_taipei_time(2026, 11, 15, 10, 0))
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 9, 58)
        )
        ecpay.add_trade(
            payment.provider_request_id,
            trade_status="1",
            payment_date="2026/10/21 10:00:00",
        )
        ecpay.trade_no_to_trade_query_error[payment.provider_request_id] = (
            requests.Timeout()
        )

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert _get_profile(user).subscription_status == SubscriptionStatus.TRIALING
        assert _get_subscription_log_levels(caplog) == ["WARNING"]

        del ecpay.trade_no_to_trade_query_error[payment.provider_request_id]
        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 23, 3, 40))

        assert ecpay.trade_info_queried_trade_nos == [payment.provider_request_id] * 2
        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE

    @pytest.mark.scenario("BILL-R29.5")
    def test_checkout_created_over_seven_days_ago_is_not_queried(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_unsubscribed_profile(user)
        _create_checkout_at(user, monkeypatch, _taipei_time(2026, 10, 15, 3, 30))

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert ecpay.trade_info_queried_trade_nos == []

    def test_checkout_created_under_seven_days_ago_is_queried(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_unsubscribed_profile(user)
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 15, 3, 41)
        )

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert ecpay.trade_info_queried_trade_nos == [payment.provider_request_id]

    @pytest.mark.scenario("BILL-R29.6")
    def test_queries_the_last_three_unpaid_checkouts_of_a_user(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_unsubscribed_profile(user)
        payments = [
            _create_checkout_at(user, monkeypatch, _taipei_time(2026, 10, 21, 10, i))
            for i in range(5)
        ]
        _record(_make_paid_result(payments[4]))

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert ecpay.trade_info_queried_trade_nos == [
            payment.provider_request_id for payment in payments[1:4]
        ]

    @pytest.mark.scenario("BILL-R29.7")
    def test_answer_with_wrong_check_mac_value_is_ignored(
        self,
        user: User,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        create_unsubscribed_profile(user)
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 9, 58)
        )
        ecpay.add_trade(
            payment.provider_request_id,
            trade_status="1",
            payment_date="2026/10/21 10:00:00",
        )
        ecpay.trade_nos_with_wrong_check_mac_value.add(payment.provider_request_id)

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        payment.refresh_from_db()
        assert payment.status != PaymentStatus.PAID
        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED
        assert _get_subscription_log_levels(caplog) == ["ERROR"]

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 23, 3, 40))

        assert ecpay.trade_info_queried_trade_nos == [payment.provider_request_id] * 2

    def test_failed_checkout_is_queried_and_can_be_paid(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """A replayed failure result cannot keep a paid checkout from being found."""
        create_unsubscribed_profile(user)
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 9, 58)
        )
        _record(_make_failed_result(payment))
        ecpay.add_trade(
            payment.provider_request_id,
            trade_status="1",
            payment_date="2026/10/21 10:00:00",
        )

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PAID
        assert _get_profile(user).subscription_status == SubscriptionStatus.ACTIVE

    def test_answer_for_another_trade_is_ignored(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        create_unsubscribed_profile(user)
        payment = _create_checkout_at(
            user, monkeypatch, _taipei_time(2026, 10, 21, 9, 58)
        )
        ecpay.add_trade(
            payment.provider_request_id,
            trade_status="1",
            payment_date="2026/10/21 10:00:00",
        )
        ecpay.trade_no_to_answered_trade_no[payment.provider_request_id] = "S999"

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert _get_profile(user).subscription_status == SubscriptionStatus.CANCELED

    def test_queries_checkouts_after_settling_renewals(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A refusal of the trade queries must not keep BILL-R22 from learning whether a
        renewal was charged, so the trade queries come last.
        """
        _subscribe(user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 20, 10, 0))
        other = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="other-oauth-id",
            email="other@example.com",
            username="Other User",
        )
        create_unsubscribed_profile(other)
        _create_checkout_at(other, monkeypatch, _taipei_time(2026, 10, 21, 10, 0))

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert ecpay.called_apis == [
            "QueryCreditCardPeriodInfo",
            "CreditCardPeriodAction",
            "QueryTradeInfo/V5",
        ]

    def test_stops_querying_once_ecpay_refuses_calls(
        self,
        ecpay: FakeEcpay,
        monkeypatch: pytest.MonkeyPatch,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        users = [
            User.objects.create_user(
                oauth_org=OAuthOrganization.GOOGLE,
                oauth_id=f"oauth-id-{i}",
                email=f"test{i}@example.com",
                username=f"Test User {i}",
            )
            for i in range(2)
        ]
        refused, skipped = (
            _create_checkout_at(user, monkeypatch, _taipei_time(2026, 10, 21, 10, i))
            for i, user in enumerate(users)
        )
        ecpay.trade_nos_refused_as_too_frequent.add(refused.provider_request_id)

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert skipped.provider_request_id not in ecpay.trade_info_queried_trade_nos
        assert _get_subscription_log_levels(caplog) == ["ERROR"]

    def test_recurring_charge_failures_are_not_queried(
        self, user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        order = _subscribe(
            user, ecpay, monkeypatch, paid_at=_taipei_time(2026, 9, 21, 10, 0)
        )
        freeze_time(monkeypatch, _taipei_time(2026, 10, 21, 10, 0))
        process_period_payment_callback(
            _make_period_callback(order, total_success_times=1, gwsr="2001", rtn_code=0)
        )

        _run_daily_processing(monkeypatch, _taipei_time(2026, 10, 22, 3, 40))

        assert ecpay.trade_info_queried_trade_nos == []


@pytest.mark.django_db(transaction=True)
def test_concurrent_results_of_one_payment_record_it_once(
    user: User, ecpay: FakeEcpay, monkeypatch: pytest.MonkeyPatch
) -> None:
    """
    ReturnURL and OrderResultURL can arrive at once. The subscription is already
    auto-renewing, so recording the payment twice would terminate its order twice.
    """
    _subscribe(user, ecpay, monkeypatch, paid_at=timezone.now() - timedelta(days=1))
    payment = _create_checkout(user)
    first_validation_started = threading.Event()
    original_validate = subscription_service._validate_paid_result

    def validate_slowly(*args: object, **kwargs: object) -> datetime:
        if not first_validation_started.is_set():
            first_validation_started.set()

            # The second result arrives while the first holds the locks.
            time.sleep(0.5)
        return original_validate(*args, **kwargs)

    monkeypatch.setattr(subscription_service, "_validate_paid_result", validate_slowly)

    def record() -> None:
        try:
            _record(_make_paid_result(payment))
        finally:
            connection.close()

    threads = [threading.Thread(target=record) for _ in range(2)]
    threads[0].start()
    first_validation_started.wait()
    threads[1].start()
    for thread in threads:
        thread.join()

    payment.refresh_from_db()
    assert payment.status == PaymentStatus.PAID
    assert ecpay.terminated_trade_nos == [payment.provider_request_id]

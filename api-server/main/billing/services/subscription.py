import logging
import uuid
from datetime import datetime, timedelta

from django.db import transaction
from django.db.models import F, Q, Window
from django.db.models.functions import RowNumber
from django.utils import timezone

from main.account.models import User
from main.billing.models import (
    BillingInterval,
    BillingProfile,
    Currency,
    PaymentStatus,
    Plan,
    SubscriptionPayment,
    SubscriptionStatus,
)
from main.billing.services.ecpay import (
    SUCCESS_RTN_CODE,
    EcpayApiError,
    EcpayClient,
    EcpayPaymentOutcome,
    EcpayPaymentResult,
    EcpayRateLimitedError,
    generate_merchant_trade_no,
    get_aio_order_result_url,
    get_aio_period_return_url,
    get_aio_return_url,
    log_ecpay_error,
    parse_payment_date,
)
from main.billing.services.entitlements import (
    ensure_billing_profile,
    is_auto_renewing,
    is_awaiting_renewal,
    is_standard_subscription_active,
    is_standard_whitelisted,
)
from main.billing.services.periods import (
    get_initial_payment,
    get_next_period_end,
    get_period_end,
)

logger = logging.getLogger(__name__)

STANDARD_PRICES = {BillingInterval.MONTH: 65, BillingInterval.YEAR: 700}
STANDARD_CURRENCY = Currency.TWD
PENDING_PAYMENT_TTL = timedelta(minutes=30)
STALE_PAYMENT_FAILURE_MESSAGE = "Payment confirmation timed out"
SUPERSEDED_PAYMENT_FAILURE_MESSAGE = "Payment checkout was replaced"
_PAYMENT_DATE_TOLERANCE = timedelta(minutes=5)
_UNPAID_CHECKOUT_QUERY_WINDOW = timedelta(days=7)
_UNPAID_CHECKOUT_QUERY_LIMIT_PER_USER = 3
_ECPAY_OUTAGE_TOLERANCE = timedelta(days=3)
_PROVIDER_REQUEST_ID_MAX_LENGTH = SubscriptionPayment._meta.get_field(
    "provider_request_id"
).max_length


class SubscriptionPaymentNotChargeableError(Exception):
    pass


class SubscriptionPaymentValidationError(Exception):
    pass


class SubscriptionNotRenewingError(Exception):
    pass


def create_subscription_checkout(
    *, user: User, interval: str, client: EcpayClient | None = None
) -> dict:
    payment = _create_pending_subscription_payment(user=user, interval=interval)
    ecpay_client = client or EcpayClient()
    form = ecpay_client.build_aio_periodic_checkout_form(
        user_id=user.id,
        merchant_trade_no=payment.provider_request_id,
        amount=payment.amount,
        billing_interval=payment.billing_interval,
        return_url=get_aio_return_url(),
        period_return_url=get_aio_period_return_url(),
        order_result_url=get_aio_order_result_url(),
    )
    payment.raw_response = form
    payment.save()
    return form


def expire_stale_pending_payments(*, now: datetime | None = None) -> int:
    now = now or timezone.now()
    return SubscriptionPayment.objects.filter(
        plan=Plan.STANDARD,
        status=PaymentStatus.PENDING,
        created_at__lt=now - PENDING_PAYMENT_TTL,
    ).update(
        status=PaymentStatus.EXPIRED,
        failure_message=STALE_PAYMENT_FAILURE_MESSAGE,
        updated_at=now,
    )


def reconcile_due_billing_profiles(*, now: datetime | None = None) -> int:
    now = now or timezone.now()
    today_start = timezone.localtime(now).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    awaiting_profiles = list(
        BillingProfile.objects.filter(
            plan=Plan.STANDARD,
            subscription_status=SubscriptionStatus.ACTIVE,
            cancel_at_period_end=False,
            current_period_ends_at__lt=today_start,
        ).values_list("pk", "current_period_ends_at")
    )
    settled_renewal_count = 0
    for profile_id, period_ended_at in awaiting_profiles:
        try:
            _settle_renewal(profile_id, now=now)
        except EcpayApiError as error:
            log_ecpay_error(
                logger,
                error,
                "Failed to settle the renewal of billing profile %s",
                profile_id,
                is_overdue=now - period_ended_at > _ECPAY_OUTAGE_TOLERANCE,
            )
            continue
        except Exception:
            logger.exception(
                "Failed to settle the renewal of billing profile %s", profile_id
            )
            continue
        settled_renewal_count += 1

    canceled_subscription_count = BillingProfile.objects.filter(
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.ACTIVE,
        current_period_ends_at__lte=now,
        cancel_at_period_end=True,
    ).update(
        plan=Plan.FREE,
        subscription_status=SubscriptionStatus.CANCELED,
        cancel_at_period_end=False,
        updated_at=now,
    )

    expired_trial_count = BillingProfile.objects.filter(
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.TRIALING,
        trial_ends_at__lte=now,
    ).update(
        plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED, updated_at=now
    )
    return settled_renewal_count + canceled_subscription_count + expired_trial_count


def terminate_pending_provider_subscriptions() -> int:
    payment_ids = list(
        SubscriptionPayment.objects.filter(
            provider_subscription_termination_pending=True
        ).values_list("pk", flat=True)
    )
    return sum(
        _terminate_extra_provider_subscription(payment_id) for payment_id in payment_ids
    )


def stop_auto_renewal(user: User) -> None:
    now = timezone.now()
    ensure_billing_profile(user)
    profile = BillingProfile.objects.select_related("initial_payment").get(user=user)
    if (
        profile.subscription_status == SubscriptionStatus.ACTIVE
        and profile.cancel_at_period_end
        and profile.current_period_ends_at > now
    ):
        return
    if not is_auto_renewing(profile):
        raise SubscriptionNotRenewingError("No active subscription to cancel")

    initial_payment = get_initial_payment(profile)
    ecpay_client = EcpayClient()
    unrecorded_charge = (
        _query_unrecorded_charge(initial_payment, client=ecpay_client)
        if is_awaiting_renewal(profile, now=now)
        else None
    )
    ecpay_client.cancel_aio_periodic_order(
        merchant_trade_no=initial_payment.provider_subscription_id
    )
    with transaction.atomic():
        if unrecorded_charge is not None:
            _record_period_charge(initial_payment, unrecorded_charge)
        profile = BillingProfile.objects.select_for_update().get(pk=profile.pk)
        if not is_auto_renewing(profile):
            return

        if profile.current_period_ends_at > timezone.now():
            profile.cancel_at_period_end = True
        else:
            profile.plan = Plan.FREE
            profile.subscription_status = SubscriptionStatus.CANCELED
        profile.save()


def _settle_renewal(profile_id: int, *, now: datetime) -> None:
    profile = BillingProfile.objects.select_related("initial_payment").get(
        pk=profile_id
    )
    if not is_awaiting_renewal(profile, now=now):
        return

    initial_payment = get_initial_payment(profile)
    ecpay_client = EcpayClient()
    unrecorded_charge = _query_unrecorded_charge(initial_payment, client=ecpay_client)
    if unrecorded_charge is not None:
        _record_period_charge(initial_payment, unrecorded_charge)
        logger.error(
            "Recorded a renewal charge of billing profile %s that no ECPay callback "
            "had recorded",
            profile_id,
        )
        return

    ecpay_client.cancel_aio_periodic_order(
        merchant_trade_no=initial_payment.provider_subscription_id
    )
    with transaction.atomic():
        profile = BillingProfile.objects.select_for_update().get(pk=profile_id)
        if is_awaiting_renewal(profile, now=now):
            profile.plan = Plan.FREE
            profile.subscription_status = SubscriptionStatus.CANCELED
            profile.ended_by_failed_renewal = True
            profile.save()
        elif is_auto_renewing(profile):
            # A charge was recorded after the query, so this period is paid, but the
            # periodic order is terminated now and will not charge again.
            profile.cancel_at_period_end = True
            profile.save()


def _query_unrecorded_charge(
    first_payment: SubscriptionPayment, *, client: EcpayClient
) -> dict | None:
    """
    Returns the latest successful charge of the payment's ECPay periodic order, in
    the shape of a PeriodReturnURL callback, if the backend has not recorded it.
    """
    periodic_order = client.query_aio_periodic_order(
        merchant_trade_no=first_payment.provider_subscription_id
    )
    charge = periodic_order.latest_successful_charge

    # The first success is the order's first charge, which started the subscription.
    if periodic_order.total_success_times <= 1 or charge is None:
        return None

    provider_request_id = _make_period_provider_request_id(
        original_trade_no=first_payment.provider_subscription_id,
        total_success_times=periodic_order.total_success_times,
        provider_transaction_id=charge.gwsr,
    )

    # A callback keys a charge by its TotalSuccessTimes and records its Gwsr, or its
    # TradeNo when Gwsr is missing, so any of the three shows the charge is recorded.
    if SubscriptionPayment.objects.filter(
        Q(provider_request_id=provider_request_id)
        | Q(
            user=first_payment.user,
            provider_subscription_id=first_payment.provider_subscription_id,
            provider_transaction_id__in=[
                charge.gwsr,
                str(charge.exec_log_entry.get("TradeNo")),
            ],
        ),
        status=PaymentStatus.PAID,
    ).exists():
        return None
    return {
        **charge.exec_log_entry,
        "TotalSuccessTimes": periodic_order.total_success_times,
        "OrderInfo": {
            "MerchantTradeNo": provider_request_id,
            "TradeNo": charge.gwsr,
            "TotalAmount": charge.amount,
        },
    }


def _terminate_extra_provider_subscription(payment_id: uuid.UUID) -> bool:
    payment = SubscriptionPayment.objects.get(pk=payment_id)
    try:
        EcpayClient().cancel_aio_periodic_order(
            merchant_trade_no=payment.provider_subscription_id
        )
    except EcpayApiError as error:
        log_ecpay_error(
            logger,
            error,
            "Failed to terminate the ECPay periodic order %s",
            payment.provider_subscription_id,
            is_overdue=timezone.now() - payment.paid_at > _ECPAY_OUTAGE_TOLERANCE,
        )
        return False

    SubscriptionPayment.objects.filter(pk=payment_id).update(
        provider_subscription_termination_pending=False, updated_at=timezone.now()
    )
    return True


@transaction.atomic
def _create_pending_subscription_payment(
    *, user: User, interval: str
) -> SubscriptionPayment:
    if interval not in STANDARD_PRICES:
        raise ValueError("Unsupported billing interval")

    ensure_billing_profile(user)
    profile = BillingProfile.objects.select_for_update().get(user=user)
    if is_standard_subscription_active(profile):
        raise SubscriptionPaymentNotChargeableError("Subscription is already active")

    if is_standard_whitelisted(user):
        raise SubscriptionPaymentNotChargeableError("User is on the Standard whitelist")

    SubscriptionPayment.objects.filter(
        user=user, plan=Plan.STANDARD, status=PaymentStatus.PENDING
    ).update(
        status=PaymentStatus.EXPIRED,
        failure_message=SUPERSEDED_PAYMENT_FAILURE_MESSAGE,
        updated_at=timezone.now(),
    )
    return SubscriptionPayment.objects.create(
        user=user,
        provider_request_id=generate_merchant_trade_no("S"),
        provider_subscription_id=None,
        plan=Plan.STANDARD,
        billing_interval=interval,
        currency=STANDARD_CURRENCY,
        amount=STANDARD_PRICES[interval],
    )


def record_payment_result(
    result: EcpayPaymentResult, *, expected_merchant_id: str
) -> None:
    payment = SubscriptionPayment.objects.checkouts().get(
        provider_request_id=result.merchant_trade_no
    )
    match result.outcome:
        case EcpayPaymentOutcome.PAID:
            if _record_payment_paid(
                payment, result, expected_merchant_id=expected_merchant_id
            ):
                _terminate_extra_provider_subscription(payment.pk)
        case EcpayPaymentOutcome.FAILED:
            _record_payment_failed(payment, result)
        case EcpayPaymentOutcome.AWAITING_CONFIRMATION | EcpayPaymentOutcome.UNPAID:
            pass


def reconcile_unpaid_checkouts(*, now: datetime | None = None) -> int:
    now = now or timezone.now()
    payments = list(
        SubscriptionPayment.objects.checkouts()
        .filter(plan=Plan.STANDARD, created_at__gt=now - _UNPAID_CHECKOUT_QUERY_WINDOW)
        .exclude(status=PaymentStatus.PAID)
        .annotate(
            rank=Window(
                RowNumber(), partition_by=F("user_id"), order_by=F("created_at").desc()
            )
        )
        .filter(rank__lte=_UNPAID_CHECKOUT_QUERY_LIMIT_PER_USER)
        .order_by("created_at")
    )
    ecpay_client = EcpayClient()
    answered_count = 0
    for index, payment in enumerate(payments):
        try:
            result = ecpay_client.query_aio_trade(
                merchant_trade_no=payment.provider_request_id
            )
        except EcpayRateLimitedError as error:
            # Every call in the next 30 minutes would be refused too.
            log_ecpay_error(
                logger,
                error,
                "ECPay refused the trade queries; %s checkouts were left unqueried",
                len(payments) - index,
            )
            break
        except EcpayApiError as error:
            log_ecpay_error(
                logger,
                error,
                "Failed to query the ECPay trade %s",
                payment.provider_request_id,
            )
            continue
        answered_count += 1
        try:
            record_payment_result(
                result, expected_merchant_id=ecpay_client.config.merchant_id
            )
        except Exception:
            logger.exception(
                "Failed to record the ECPay trade %s", payment.provider_request_id
            )
            continue
        if result.outcome is EcpayPaymentOutcome.PAID:
            logger.error(
                "Recorded the payment of the ECPay trade %s that no ECPay callback had "
                "recorded",
                payment.provider_request_id,
            )
    return answered_count


def get_last_checkout_status(user: User) -> str | None:
    return (
        SubscriptionPayment.objects.checkouts()
        .filter(user=user)
        .order_by("-created_at")
        .values_list("status", flat=True)
        .first()
    )


@transaction.atomic
def _record_payment_paid(
    payment: SubscriptionPayment,
    result: EcpayPaymentResult,
    *,
    expected_merchant_id: str,
) -> bool:
    """
    Returns whether the payment's ECPay periodic order must be terminated, because
    the subscription was already auto-renewing (BILL-R27).
    """
    ensure_billing_profile(payment.user)
    profile = BillingProfile.objects.select_for_update().get(user=payment.user)
    payment = SubscriptionPayment.objects.select_for_update().get(pk=payment.pk)
    if payment.status == PaymentStatus.PAID:
        return False

    _validate_paid_result(payment, result, expected_merchant_id=expected_merchant_id)
    paid_at = _parse_paid_at(payment, result.payment_date, now=timezone.now())
    payment.status = PaymentStatus.PAID
    payment.provider_transaction_id = result.trade_no
    payment.provider_subscription_id = payment.provider_request_id
    payment.paid_at = paid_at
    payment.raw_response = result.raw
    if is_auto_renewing(profile):
        payment.provider_subscription_termination_pending = True
        payment.save()
        return True

    payment.save()
    profile.plan = Plan.STANDARD
    profile.subscription_status = SubscriptionStatus.ACTIVE
    profile.billing_interval = payment.billing_interval
    profile.initial_payment = payment
    profile.current_period_started_at = payment.paid_at
    profile.current_period_ends_at = get_period_end(
        payment.paid_at, payment.billing_interval, 1
    )
    profile.cancel_at_period_end = False
    profile.ended_by_failed_renewal = False
    profile.save()
    return False


@transaction.atomic
def _record_payment_failed(
    payment: SubscriptionPayment, result: EcpayPaymentResult
) -> None:
    payment = SubscriptionPayment.objects.select_for_update().get(pk=payment.pk)
    if payment.status == PaymentStatus.PAID:
        return

    payment.status = PaymentStatus.FAILED
    payment.failure_message = result.message[:256]
    payment.raw_response = result.raw
    payment.save()


def _validate_paid_result(
    payment: SubscriptionPayment,
    result: EcpayPaymentResult,
    *,
    expected_merchant_id: str,
) -> None:
    if result.merchant_id != expected_merchant_id:
        raise SubscriptionPaymentValidationError("Payment merchant id mismatch")

    _validate_trade_no(payment, result.trade_no)
    _validate_amount(payment, result.amount)


def _parse_paid_at(
    payment: SubscriptionPayment, payment_date: str | None, *, now: datetime
) -> datetime:
    if payment_date is None:
        raise SubscriptionPaymentValidationError("Payment date missing")

    try:
        paid_at = parse_payment_date(payment_date)
    except ValueError as error:
        raise SubscriptionPaymentValidationError("Payment date is invalid") from error

    if not (
        payment.created_at - _PAYMENT_DATE_TOLERANCE
        <= paid_at
        <= now + _PAYMENT_DATE_TOLERANCE
    ):
        raise SubscriptionPaymentValidationError("Payment date is out of range")
    return paid_at


def _validate_trade_no(payment: SubscriptionPayment, trade_no: str | None) -> None:
    if not trade_no:
        raise SubscriptionPaymentValidationError(
            "Payment provider transaction id missing"
        )

    if (
        SubscriptionPayment.objects.filter(
            provider_transaction_id=trade_no, status=PaymentStatus.PAID
        )
        .exclude(pk=payment.pk)
        .exists()
    ):
        raise SubscriptionPaymentValidationError(
            "Payment provider transaction id already used"
        )


def _validate_amount(payment: SubscriptionPayment, amount: object) -> None:
    if amount is None:
        raise SubscriptionPaymentValidationError("Payment amount missing")

    try:
        parsed_amount = int(amount)
    except (TypeError, ValueError) as error:
        raise SubscriptionPaymentValidationError("Payment amount is invalid") from error

    if parsed_amount != payment.amount:
        raise SubscriptionPaymentValidationError("Payment amount mismatch")


def process_period_payment_callback(
    data: dict, *, expected_merchant_id: str | None = None
) -> None:
    original_trade_no = data.get("MerchantTradeNo")
    if not original_trade_no:
        raise SubscriptionPaymentValidationError("Period trade number missing")

    first_payment = (
        SubscriptionPayment.objects.select_related("user")
        .filter(provider_subscription_id=original_trade_no, status=PaymentStatus.PAID)
        .order_by("created_at")
        .first()
    )
    if first_payment is None:
        first_payment = (
            SubscriptionPayment.objects.select_related("user")
            .filter(provider_request_id=original_trade_no, status=PaymentStatus.PAID)
            .first()
        )
    if first_payment is None:
        raise SubscriptionPaymentValidationError(
            "Original subscription payment missing"
        )

    provider_transaction_id = str(data.get("Gwsr") or data.get("TradeNo") or "")
    if not provider_transaction_id:
        raise SubscriptionPaymentValidationError(
            "Period provider transaction id missing"
        )

    if str(data.get("RtnCode")) != SUCCESS_RTN_CODE:
        _record_period_charge_failure(
            first_payment, provider_transaction_id=provider_transaction_id, data=data
        )
        return

    _record_period_charge(
        first_payment,
        {
            **data,
            "OrderInfo": {
                "MerchantTradeNo": _make_period_provider_request_id(
                    original_trade_no=original_trade_no,
                    total_success_times=data.get("TotalSuccessTimes"),
                    provider_transaction_id=provider_transaction_id,
                ),
                "TradeNo": provider_transaction_id,
                "TotalAmount": data.get("Amount"),
            },
        },
        expected_merchant_id=expected_merchant_id,
    )


@transaction.atomic
def _record_period_charge(
    first_payment: SubscriptionPayment,
    data: dict,
    *,
    expected_merchant_id: str | None = None,
) -> None:
    order_info = data["OrderInfo"]
    profile = BillingProfile.objects.select_for_update().get(user=first_payment.user)
    payment = (
        SubscriptionPayment.objects.select_for_update()
        .filter(provider_request_id=order_info["MerchantTradeNo"])
        .first()
    )
    if payment is not None and payment.status == PaymentStatus.PAID:
        return

    if payment is None:
        payment = SubscriptionPayment(
            user=first_payment.user,
            provider_request_id=order_info["MerchantTradeNo"],
            provider_subscription_id=first_payment.provider_subscription_id,
            plan=Plan.STANDARD,
            billing_interval=first_payment.billing_interval,
            currency=STANDARD_CURRENCY,
            amount=int(order_info.get("TotalAmount") or first_payment.amount),
        )
    if expected_merchant_id is not None and data.get("MerchantID") != (
        expected_merchant_id
    ):
        raise SubscriptionPaymentValidationError("Payment merchant id mismatch")

    _validate_trade_no(payment, order_info.get("TradeNo"))
    _validate_amount(payment, order_info.get("TotalAmount"))
    payment.status = PaymentStatus.PAID
    payment.provider_transaction_id = order_info["TradeNo"]
    payment.paid_at = timezone.now()
    payment.raw_response = data
    payment.save()

    if profile.initial_payment_id == first_payment.pk and is_auto_renewing(profile):
        profile.current_period_started_at = profile.current_period_ends_at
        profile.current_period_ends_at = get_next_period_end(profile)
        profile.save()


def _record_period_charge_failure(
    first_payment: SubscriptionPayment, *, provider_transaction_id: str, data: dict
) -> None:
    SubscriptionPayment.objects.get_or_create(
        provider_request_id=_make_period_failure_provider_request_id(
            original_trade_no=first_payment.provider_subscription_id,
            provider_transaction_id=provider_transaction_id,
        ),
        defaults={
            "user": first_payment.user,
            "provider_subscription_id": first_payment.provider_subscription_id,
            "plan": Plan.STANDARD,
            "billing_interval": first_payment.billing_interval,
            "currency": STANDARD_CURRENCY,
            "amount": int(data.get("Amount") or first_payment.amount),
            "status": PaymentStatus.FAILED,
            "failure_message": data.get("RtnMsg", "")[:256],
            "raw_response": data,
        },
    )


def _make_period_provider_request_id(
    *, original_trade_no: str, total_success_times: object, provider_transaction_id: str
) -> str:
    # The callback of a charge and the query for it (BILL-R22) both make this ID, so
    # TotalSuccessTimes must count the first charge in both. Otherwise the callback of a
    # later charge gets the ID of a charge the query recorded, and that later charge is
    # left out until the next daily job. The query's does count it: it is 1 right after
    # the first payment (seen in ECPay's stage environment). The callback's is untested;
    # see 「訂閱流程少見情況的修正」 in docs/plans/roadmap.md.
    suffix = str(total_success_times or provider_transaction_id)
    return f"{original_trade_no}P{suffix}"[:_PROVIDER_REQUEST_ID_MAX_LENGTH]


def _make_period_failure_provider_request_id(
    *, original_trade_no: str, provider_transaction_id: str
) -> str:
    # Keyed apart from the successful charges, whose key holds TotalSuccessTimes,
    # which a failed charge does not advance.
    return f"{original_trade_no}F{provider_transaction_id}"[
        :_PROVIDER_REQUEST_ID_MAX_LENGTH
    ]

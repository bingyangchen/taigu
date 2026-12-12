from datetime import datetime, timedelta

from django.utils import timezone

from main.account.models import User
from main.billing.models import (
    BillingInterval,
    BillingProfile,
    PaymentStatus,
    Plan,
    SubscriptionPayment,
    SubscriptionStatus,
)


def create_trialing_profile(user: User, *, trial_ends_at: datetime) -> BillingProfile:
    return BillingProfile.objects.create(
        user=user,
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.TRIALING,
        trial_started_at=trial_ends_at - timedelta(days=31),
        trial_ends_at=trial_ends_at,
    )


def create_unsubscribed_profile(user: User) -> BillingProfile:
    """A user who never subscribed and whose trial ended 9 days ago."""
    trial_ends_at = timezone.now() - timedelta(days=9)
    return BillingProfile.objects.create(
        user=user,
        plan=Plan.FREE,
        subscription_status=SubscriptionStatus.CANCELED,
        trial_started_at=trial_ends_at - timedelta(days=31),
        trial_ends_at=trial_ends_at,
    )


def create_paid_profile(user: User, *, period_ends_at: datetime) -> BillingProfile:
    """A monthly subscription renewing automatically, paid for the period ending then."""
    period_started_at = period_ends_at - timedelta(days=31)
    initial_payment = SubscriptionPayment.objects.create(
        user=user,
        provider_request_id="S1",
        provider_subscription_id="S1",
        provider_transaction_id="T1",
        billing_interval=BillingInterval.MONTH,
        amount=65,
        status=PaymentStatus.PAID,
        paid_at=period_started_at,
    )
    return BillingProfile.objects.create(
        user=user,
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.ACTIVE,
        initial_payment=initial_payment,
        current_period_started_at=period_started_at,
        current_period_ends_at=period_ends_at,
    )


def create_stopped_profile(
    user: User, *, period_ends_at: datetime | None = None
) -> BillingProfile:
    """
    A monthly subscription whose auto-renewal stopped, with its period ending at
    `period_ends_at`, 20 days from now by default.
    """
    period_ends_at = period_ends_at or timezone.now() + timedelta(days=20)
    return BillingProfile.objects.create(
        user=user,
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.ACTIVE,
        current_period_started_at=period_ends_at - timedelta(days=31),
        current_period_ends_at=period_ends_at,
        cancel_at_period_end=True,
    )

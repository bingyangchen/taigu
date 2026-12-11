from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from _pytest.monkeypatch import MonkeyPatch
from django.utils import timezone

from main.account.models import User
from main.billing.models import BillingProfile, Plan, SubscriptionStatus

TAIPEI = ZoneInfo("Asia/Taipei")


def freeze_time(monkeypatch: MonkeyPatch, now: datetime) -> None:
    monkeypatch.setattr("django.utils.timezone.now", lambda: now)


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


def create_stopped_profile(user: User) -> BillingProfile:
    """A monthly subscription whose auto-renewal stopped, with 20 days left."""
    return BillingProfile.objects.create(
        user=user,
        plan=Plan.STANDARD,
        subscription_status=SubscriptionStatus.ACTIVE,
        current_period_started_at=timezone.now() - timedelta(days=10),
        current_period_ends_at=timezone.now() + timedelta(days=20),
        cancel_at_period_end=True,
    )

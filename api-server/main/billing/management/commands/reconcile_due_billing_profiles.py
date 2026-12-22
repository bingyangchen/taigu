from typing import Any

from django.core.management.base import BaseCommand

from main.billing.services.subscription import (
    expire_stale_pending_payments,
    reconcile_due_billing_profiles,
    reconcile_unpaid_checkouts,
    terminate_pending_provider_subscriptions,
)


class Command(BaseCommand):
    def handle(self, *args: Any, **options: Any) -> None:
        expired_payments = expire_stale_pending_payments()
        billing_profile_updates = reconcile_due_billing_profiles()

        # After BILL-R22's queries, so that the trade queries cannot get ECPay to
        # refuse those (BILL-R29).
        queried_checkouts = reconcile_unpaid_checkouts()
        terminated_periodic_orders = terminate_pending_provider_subscriptions()
        self.stdout.write(
            self.style.SUCCESS(
                "Reconciled due billing profiles: "
                f"updated {billing_profile_updates}, "
                f"expired pending payments {expired_payments}, "
                f"queried unpaid checkouts {queried_checkouts}, "
                f"terminated periodic orders {terminated_periodic_orders}"
            )
        )

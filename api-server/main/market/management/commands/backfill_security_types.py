from typing import Any

from django.core.management.base import BaseCommand

from main.market.services.securities import backfill_security_types


class Command(BaseCommand):
    help = "Write the security type of every stock that has none yet. Safe to rerun."

    def handle(self, *args: Any, **options: Any) -> None:
        count = backfill_security_types()
        self.stdout.write(f"Wrote the security types of {count} stocks.")

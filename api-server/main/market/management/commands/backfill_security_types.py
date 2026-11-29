from django.core.management.base import BaseCommand

from main.market.services import backfill_security_types


class Command(BaseCommand):
    help = "Write the security type of every stock that has none yet. Safe to rerun."

    def handle(self, *args, **options) -> None:  # noqa: ANN002, ANN003
        backfill_security_types()

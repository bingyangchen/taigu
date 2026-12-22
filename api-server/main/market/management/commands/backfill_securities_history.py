from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser

from main.market.models import Security
from main.market.services.securities_history import (
    backfill_all_securities_history,
    backfill_securities_history,
)


class Command(BaseCommand):
    help = (
        "Fill in the daily closes missing from the retention period, of every "
        "security or of the given ones. Safe to rerun."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "security_ids",
            nargs="*",
            help=(
                "Securities to fill in from both markets, such as ones that moved "
                "from the OTC market to the listed market. Omit to fill in every "
                "security from its own market."
            ),
        )

    def handle(self, *args: Any, **options: Any) -> None:
        security_ids = set(options["security_ids"])
        if unknown_ids := security_ids - set(
            Security.objects.filter(pk__in=security_ids).values_list("pk", flat=True)
        ):
            raise CommandError(
                "Not in the security table: " + ", ".join(sorted(unknown_ids))
            )
        failures = (
            backfill_securities_history(security_ids)
            if security_ids
            else backfill_all_securities_history()
        )
        if failures:
            raise CommandError(
                "Could not fetch these closes; run the command again: "
                + ", ".join(f"{market} {day}" for market, day in failures)
            )

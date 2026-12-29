from datetime import date
from typing import Any

from django.core.management.base import BaseCommand, CommandError, CommandParser

from main.market.services.securities_history import correct_securities_history


class Command(BaseCommand):
    help = (
        "Make the daily closes from a date to today the same as the ones TWSE and "
        "TPEx publish: replace the wrong ones, add the missing ones and delete those "
        "of days on which a security did not trade. Safe to rerun."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--since",
            type=date.fromisoformat,
            required=True,
            help="The first date to correct, such as 2026-06-13.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        if skipped_dates := correct_securities_history(options["since"]):
            raise CommandError(
                "Could not get the closes of these dates; run the command again from "
                "the first one: " + ", ".join(map(str, skipped_dates))
            )

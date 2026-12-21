from datetime import date
from typing import Any

from django.core.management.base import BaseCommand, CommandParser

from main.market.services.market_index_history import correct_market_indices_history


class Command(BaseCommand):
    help = (
        "Replace the closing indices from a date to today with the ones TWSE and "
        "TPEx publish after the market closes. Safe to rerun."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument(
            "--since",
            type=date.fromisoformat,
            required=True,
            help="The first date to correct, such as 2026-06-13.",
        )

    def handle(self, *args: Any, **options: Any) -> None:
        correct_market_indices_history(options["since"])

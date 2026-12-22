from typing import Any

from django.core.management.base import BaseCommand

from main.market.services.realtime_quotes import fetch_and_store_realtime_quotes


class Command(BaseCommand):
    def handle(self, *args: Any, **options: Any) -> None:
        fetch_and_store_realtime_quotes()

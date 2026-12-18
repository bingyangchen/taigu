from django.core.management.base import BaseCommand

from main.market.services.realtime_quotes import fetch_and_store_realtime_quotes


class Command(BaseCommand):
    def handle(self, *args, **options) -> None:  # noqa: ANN002, ANN003
        fetch_and_store_realtime_quotes()

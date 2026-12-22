from typing import Any

from django.core.management.base import BaseCommand

from main.market.services.material_facts import update_material_facts


class Command(BaseCommand):
    def handle(self, *args: Any, **options: Any) -> None:
        update_material_facts()

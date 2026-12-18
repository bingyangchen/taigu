from django.core.management.base import BaseCommand

from main.market.services.material_facts import update_material_facts


class Command(BaseCommand):
    def handle(self, *args, **options) -> None:  # noqa: ANN002, ANN003
        update_material_facts()

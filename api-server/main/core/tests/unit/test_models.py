from datetime import datetime

import pytest
from django.db import models
from django.utils import timezone

from main.core.models import CreateUpdateDateModel
from main.market import Frequency
from main.market.models import History, Security


@pytest.mark.django_db
class TestCreateUpdateDateModel:
    def test_model_is_abstract(self) -> None:
        assert CreateUpdateDateModel._meta.abstract is True

    def test_model_inherits_timestamp_fields(self) -> None:
        model_fields = [field.name for field in History._meta.fields]
        assert "created_at" in model_fields
        assert "updated_at" in model_fields

    def test_timestamp_field_properties(self) -> None:
        created_at_field = History._meta.get_field("created_at")
        updated_at_field = History._meta.get_field("updated_at")

        assert isinstance(created_at_field, models.DateTimeField)
        assert created_at_field.auto_now_add is True
        assert created_at_field.auto_now is False

        assert isinstance(updated_at_field, models.DateTimeField)
        assert updated_at_field.auto_now is True
        assert updated_at_field.auto_now_add is False

    def test_timestamp_behavior(self) -> None:
        security = Security.objects.create(id="TEST001", name="Test Company")

        instance = History.objects.create(
            security=security,
            frequency=Frequency.DAILY,
            date=timezone.now().date(),
            quantity=1000,
            close_price=100.0,
        )

        assert instance.created_at is not None
        assert instance.updated_at is not None
        assert isinstance(instance.created_at, datetime)
        assert isinstance(instance.updated_at, datetime)

        time_diff = abs((instance.updated_at - instance.created_at).total_seconds())
        assert time_diff < 0.1

        original_created_at = instance.created_at
        original_updated_at = instance.updated_at

        instance.close_price = 105.0
        instance.save()
        instance.refresh_from_db()

        assert instance.created_at == original_created_at
        assert instance.updated_at > original_updated_at

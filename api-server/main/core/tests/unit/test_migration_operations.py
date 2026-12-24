import pytest
from django.db import DataError, IntegrityError, connection
from django.db.migrations import CreateModel
from django.db.migrations.state import ProjectState
from django.db.models import BigAutoField, CharField, TextField

from main.core.migration_operations import AlterFieldWithoutCast

_APP_LABEL = "notes"


def _shorten_column_holding(text: str | None) -> str:
    create = CreateModel(
        "Note", [("id", BigAutoField(primary_key=True)), ("text", TextField(null=True))]
    )
    shorten = AlterFieldWithoutCast("note", "text", CharField(max_length=3))
    empty, created = ProjectState(), ProjectState()
    create.state_forwards(_APP_LABEL, created)
    shortened = created.clone()
    shorten.state_forwards(_APP_LABEL, shortened)

    with connection.schema_editor() as schema_editor:
        create.database_forwards(_APP_LABEL, schema_editor, empty, created)
    created.apps.get_model(_APP_LABEL, "Note").objects.create(text=text)
    with connection.schema_editor() as schema_editor:
        shorten.database_forwards(_APP_LABEL, schema_editor, created, shortened)
    return shortened.apps.get_model(_APP_LABEL, "Note").objects.get().text


@pytest.mark.django_db
class TestAlterFieldWithoutCast:
    def test_text_that_fits_is_kept(self) -> None:
        assert _shorten_column_holding("法說會") == "法說會"

    def test_text_that_is_too_long_fails_the_migration(self) -> None:
        """Losing the end of what a user wrote could not be undone."""
        with pytest.raises(DataError):
            _shorten_column_holding("等法說會")

    def test_other_changes_to_the_field_apply(self) -> None:
        """
        `makemigrations --check` compares the models with the migrations, not with the
        database, so it would not report a change that the database never got.
        """
        with pytest.raises(IntegrityError):
            _shorten_column_holding(None)

from django.contrib.postgres.operations import AddIndexConcurrently
from django.db.backends.base.schema import BaseDatabaseSchemaEditor
from django.db.migrations import AlterField
from django.db.migrations.state import ProjectState


class RerunnableAddIndexConcurrently(AddIndexConcurrently):
    """
    A concurrent index build that fails leaves an invalid index behind, which makes
    rerunning the migration fail with "already exists". This drops any such index
    before building it.
    """

    def database_forwards(
        self,
        app_label: str,
        schema_editor: BaseDatabaseSchemaEditor,
        from_state: ProjectState,
        to_state: ProjectState,
    ) -> None:
        schema_editor.execute(
            "DROP INDEX CONCURRENTLY IF EXISTS "
            f"{schema_editor.quote_name(self.index.name)}"
        )
        super().database_forwards(app_label, schema_editor, from_state, to_state)


class AlterFieldWithoutCast(AlterField):
    """
    An `AlterField` that fails the migration when a value is too long for the new type,
    instead of cutting it short. See "使用者能存多少資料" in docs/specs/architecture.md.

    It changes the type before Django does, so nothing is left for Django's cast to cut.
    """

    def database_forwards(
        self,
        app_label: str,
        schema_editor: BaseDatabaseSchemaEditor,
        from_state: ProjectState,
        to_state: ProjectState,
    ) -> None:
        model = to_state.apps.get_model(app_label, self.model_name)
        field = model._meta.get_field(self.name)
        schema_editor.execute(
            f"ALTER TABLE {schema_editor.quote_name(model._meta.db_table)} "
            f"ALTER COLUMN {schema_editor.quote_name(field.column)} "
            f"TYPE {field.db_type(schema_editor.connection)}"
        )
        super().database_forwards(app_label, schema_editor, from_state, to_state)

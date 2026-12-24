from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("stock_memo", "0002_rename_company_security")]

    operations = [
        # `0001_initial` already declares `note` as text, but a database that is older
        # than the squash into that migration still has varchar(4096), which is shorter
        # than STOCK-R14 allows. PostgreSQL changes the type without rewriting the table.
        migrations.RunSQL(
            "ALTER TABLE stock_memo ALTER COLUMN note TYPE text",
            reverse_sql=migrations.RunSQL.noop,
        ),
    ]

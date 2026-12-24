from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("stock_memo", "0002_rename_company_security")]

    operations = [
        # `AlterField` would add `USING note::varchar(4096)`, which cuts longer text short
        # instead of failing.
        migrations.RunSQL(
            "ALTER TABLE stock_memo ALTER COLUMN note TYPE varchar(4096)",
            reverse_sql="ALTER TABLE stock_memo ALTER COLUMN note TYPE text",
            state_operations=[
                migrations.AlterField(
                    model_name="stockmemo",
                    name="note",
                    field=models.CharField(db_default="", max_length=4096),
                ),
            ],
        ),
    ]

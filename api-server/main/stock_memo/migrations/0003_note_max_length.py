from django.db import migrations, models

from main.core.migration_operations import AlterFieldWithoutCast


class Migration(migrations.Migration):
    dependencies = [("stock_memo", "0002_rename_company_security")]

    operations = [
        AlterFieldWithoutCast(
            model_name="stockmemo",
            name="note",
            field=models.CharField(db_default="", max_length=4096),
        ),
    ]

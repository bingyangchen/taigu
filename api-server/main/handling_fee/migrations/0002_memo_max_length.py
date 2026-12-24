from django.db import migrations, models

from main.core.migration_operations import AlterFieldWithoutCast


class Migration(migrations.Migration):
    dependencies = [("handling_fee", "0001_initial")]

    operations = [
        AlterFieldWithoutCast(
            model_name="handlingfeediscountrecord",
            name="memo",
            field=models.CharField(db_default="", max_length=100),
        ),
    ]

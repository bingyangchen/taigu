from django.db import migrations, models

from main.core.migration_operations import AlterFieldWithoutCast


class Migration(migrations.Migration):
    dependencies = [("issue_report", "0004_issue_report_indexes")]

    operations = [
        AlterFieldWithoutCast(
            model_name="issuereport",
            name="body",
            field=models.CharField(max_length=5000),
        ),
    ]

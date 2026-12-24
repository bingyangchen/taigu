from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("issue_report", "0004_issue_report_indexes")]

    operations = [
        # `AlterField` would add `USING body::varchar(5000)`, which cuts longer text short
        # instead of failing.
        migrations.RunSQL(
            "ALTER TABLE issue_report ALTER COLUMN body TYPE varchar(5000)",
            reverse_sql="ALTER TABLE issue_report ALTER COLUMN body TYPE text",
            state_operations=[
                migrations.AlterField(
                    model_name="issuereport",
                    name="body",
                    field=models.CharField(max_length=5000),
                ),
            ],
        ),
    ]

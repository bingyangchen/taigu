from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("issue_report", "0004_issue_report_indexes")]

    operations = [
        # `AlterField` would cut longer text short without an error.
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

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("handling_fee", "0001_initial")]

    operations = [
        # `AlterField` would add `USING memo::varchar(100)`, which cuts longer text short
        # instead of failing.
        migrations.RunSQL(
            "ALTER TABLE handling_fee_discount_record ALTER COLUMN memo TYPE varchar(100)",
            reverse_sql="ALTER TABLE handling_fee_discount_record ALTER COLUMN memo TYPE text",
            state_operations=[
                migrations.AlterField(
                    model_name="handlingfeediscountrecord",
                    name="memo",
                    field=models.CharField(db_default="", max_length=100),
                ),
            ],
        ),
    ]

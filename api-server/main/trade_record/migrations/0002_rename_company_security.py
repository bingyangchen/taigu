from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("trade_record", "0001_initial"),
        ("market", "0006_security"),
    ]

    operations = [
        migrations.RenameField(
            model_name="traderecord", old_name="company", new_name="security"
        ),
    ]

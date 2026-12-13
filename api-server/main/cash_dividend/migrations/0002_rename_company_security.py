from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("cash_dividend", "0001_initial"),
        ("market", "0006_security"),
    ]

    operations = [
        migrations.RenameField(
            model_name="cashdividendrecord", old_name="company", new_name="security"
        ),
    ]

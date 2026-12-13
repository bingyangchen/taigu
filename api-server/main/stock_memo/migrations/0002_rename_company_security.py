from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("stock_memo", "0001_initial"),
        ("market", "0006_security"),
    ]

    operations = [
        migrations.RenameField(
            model_name="stockmemo", old_name="company", new_name="security"
        ),
    ]

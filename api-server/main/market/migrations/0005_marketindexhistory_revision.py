from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("market", "0004_company_security_type"),
    ]

    operations = [
        # Existing closes form revision 1, so a client that has synced nothing,
        # which sends revision 0, still receives them.
        migrations.AddField(
            model_name="marketindexhistory",
            name="revision",
            field=models.PositiveBigIntegerField(db_index=True, default=1),
            preserve_default=False,
        ),
    ]

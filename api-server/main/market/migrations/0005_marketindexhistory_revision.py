import main.market.models
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('market', '0004_company_security_type'),
    ]

    operations = [
        migrations.AddField(
            model_name='marketindexhistory',
            name='revision',
            field=models.PositiveBigIntegerField(db_default=main.market.models.NowInMicroseconds(), db_index=True),
        ),
    ]

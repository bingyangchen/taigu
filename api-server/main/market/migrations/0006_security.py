from django.db import migrations, models

# stock_info rows with a price of 0 were placeholders that update_company_list
# created for a security without a quote, so their quotes become null.
_COPY_QUOTES_SQL = """
UPDATE security
SET quote_date = stock_info.date,
    quantity = stock_info.quantity,
    close_price = stock_info.close_price,
    fluct_price = stock_info.fluct_price
FROM stock_info
WHERE stock_info.company_id = security.id AND stock_info.close_price > 0
"""

_RESTORE_QUOTES_SQL = """
INSERT INTO stock_info (
    company_id, date, quantity, close_price, fluct_price, created_at, updated_at
)
SELECT id, quote_date, quantity, close_price, fluct_price, NOW(), NOW()
FROM security
WHERE quote_date IS NOT NULL
"""


class Migration(migrations.Migration):
    # The other apps' models that reference Company come first, so the rename
    # repoints them.
    dependencies = [
        ("market", "0005_marketindexhistory_revision"),
        ("cash_dividend", "0001_initial"),
        ("favorite", "0001_initial"),
        ("stock_memo", "0001_initial"),
        ("trade_plan", "0001_initial"),
        ("trade_record", "0001_initial"),
    ]

    operations = [
        migrations.RenameModel(old_name="Company", new_name="Security"),
        migrations.AlterModelTable(name="security", table="security"),
        migrations.RenameField(model_name="security", old_name="stock_id", new_name="id"),
        migrations.RenameField(
            model_name="security", old_name="trade_type", new_name="market"
        ),
        migrations.AddField(
            model_name="security",
            name="is_delisted",
            field=models.BooleanField(db_default=False),
        ),
        migrations.AddField(
            model_name="security",
            name="quote_date",
            field=models.DateField(null=True),
        ),
        migrations.AddField(
            model_name="security",
            name="quantity",
            field=models.PositiveBigIntegerField(null=True),
        ),
        migrations.AddField(
            model_name="security",
            name="close_price",
            field=models.FloatField(null=True),
        ),
        migrations.AddField(
            model_name="security",
            name="fluct_price",
            field=models.FloatField(null=True),
        ),
        migrations.RunSQL(_COPY_QUOTES_SQL, reverse_sql=_RESTORE_QUOTES_SQL),
        migrations.DeleteModel(name="StockInfo"),
        migrations.RenameField(
            model_name="stockpriceperminute", old_name="company", new_name="security"
        ),
        migrations.RenameField(
            model_name="history", old_name="company", new_name="security"
        ),
        migrations.RenameField(
            model_name="materialfact", old_name="company", new_name="security"
        ),
    ]

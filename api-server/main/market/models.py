from django.db.models import (
    CASCADE,
    BigIntegerField,
    BooleanField,
    CharField,
    DateField,
    DateTimeField,
    FloatField,
    ForeignKey,
    Func,
    Model,
    PositiveBigIntegerField,
    PositiveSmallIntegerField,
    TextField,
)

from main.core.models import CreateUpdateDateModel
from main.market import Frequency, Market, SecurityType


class Security(Model):
    # The security code, such as "2330" or "0050", not a serial number. A code
    # never passes to another security (docs/specs/architecture.md, Data Model).
    id = CharField(max_length=32, primary_key=True)
    name = CharField(max_length=32)
    market = CharField(max_length=4, choices=Market.CHOICES, null=True)
    security_type = CharField(max_length=16, choices=SecurityType.CHOICES, null=True)
    business = TextField(db_default="")
    is_delisted = BooleanField(db_default=False)

    # The quote of the latest trading day; all null until the first quote.
    quote_date = DateField(null=True)
    quantity = PositiveBigIntegerField(null=True)
    close_price = FloatField(null=True)
    fluct_price = FloatField(null=True)

    class Meta:
        db_table = "security"

    def __str__(self) -> str:
        return f"{self.name}({self.pk})"


class MarketIndexPerMinute(CreateUpdateDateModel):
    market = CharField(max_length=4, choices=Market.CHOICES)
    date = DateField()
    number = PositiveSmallIntegerField()
    price = FloatField()
    fluct_price = FloatField()

    class Meta:
        db_table = "market_index_per_minute"
        unique_together = [["market", "date", "number"]]


class StockPricePerMinute(CreateUpdateDateModel):
    security: Security = ForeignKey(  # type: ignore
        Security,
        on_delete=CASCADE,
        related_name="stock_prices_per_minute",
        db_index=False,
    )
    date = DateField()
    number = PositiveSmallIntegerField()
    price = FloatField()
    fluct_price = FloatField()

    class Meta:
        db_table = "stock_price_per_minute"
        unique_together = [["security", "date", "number"]]


class NowInMicroseconds(Func):
    template = "(EXTRACT(EPOCH FROM CLOCK_TIMESTAMP()) * 1000000)::bigint"
    output_field = BigIntegerField()


class MarketIndexHistory(CreateUpdateDateModel):
    market = CharField(max_length=4, choices=Market.CHOICES)
    date = DateField(db_index=True)
    close_price = FloatField()
    revision = PositiveBigIntegerField(db_index=True, db_default=NowInMicroseconds())

    class Meta:
        db_table = "market_index_history"
        unique_together = [["market", "date"]]

    def __str__(self) -> str:
        return f"{self.market}({self.date})"


class History(CreateUpdateDateModel):
    security: Security = ForeignKey(  # type: ignore
        Security, on_delete=CASCADE, related_name="history", db_index=False
    )
    frequency = CharField(max_length=8, choices=Frequency.CHOICES)
    date = DateField(db_index=True)
    quantity = PositiveBigIntegerField()
    close_price = FloatField()

    class Meta:
        db_table = "history"
        unique_together = [["security", "frequency", "date"]]

    def __str__(self) -> str:
        return f"{self.security_id}({self.date}-{self.frequency})"


class MaterialFact(CreateUpdateDateModel):
    security: Security = ForeignKey(  # type: ignore
        Security, on_delete=CASCADE, related_name="material_facts", db_index=False
    )
    date_time = DateTimeField()
    title = TextField(db_default="")
    description = TextField(db_default="")

    class Meta:
        db_table = "material_fact"
        unique_together = [["security", "date_time"]]

    def __str__(self) -> str:
        return f"{self.security_id}({self.date_time})"

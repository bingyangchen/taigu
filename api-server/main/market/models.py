import logging
import re
from collections.abc import MutableMapping
from typing import Any

import requests
import urllib3
from django.db.models import (
    CASCADE,
    BigIntegerField,
    CharField,
    DateField,
    DateTimeField,
    FloatField,
    ForeignKey,
    Func,
    Manager,
    Model,
    OneToOneField,
    PositiveBigIntegerField,
    PositiveSmallIntegerField,
    TextField,
)
from pyquery import PyQuery

from main.core.models import CreateUpdateDateModel
from main.market import (
    Frequency,
    SecurityType,
    ThirdPartyApi,
    TradeType,
    UnknownStockIdError,
)

logger = logging.getLogger(__name__)


class CompanyManager(Manager):
    def get_or_create(
        self,
        defaults: MutableMapping[str, Any] | None = None,
        **kwargs,  # noqa: ANN003
    ) -> tuple["Company", bool]:
        primary_key = kwargs.get("pk") or kwargs.get("stock_id")
        if primary_key is None:
            raise TypeError("missing 1 required argument: 'stock_id' ('pk')")
        try:
            return (self.get(pk=primary_key), False)
        except self.model.DoesNotExist:
            defaults = (
                CompanyManager.fetch_company_info(primary_key)
                if defaults is None
                else defaults
            )
            return (super().create(pk=primary_key, **defaults), True)

    @classmethod
    def fetch_company_info(cls, sid: str) -> dict:
        urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
        basic_info_response = requests.post(
            f"{ThirdPartyApi.company_info}{sid}",
            timeout=5,
            verify=False,  # noqa: S501
        )
        # The security is the page's second row. A code the page does not know has no
        # such row.
        basic_info_document = PyQuery(basic_info_response.text)
        company_name = basic_info_document.find(
            "tr:nth-child(2)>td:nth-child(4)"
        ).text()
        trade_type = basic_info_document.find("tr:nth-child(2)>td:nth-child(5)").text()
        trade_type = TradeType.TRADE_TYPE_ZH_ENG_MAP.get(str(trade_type))
        security_category = basic_info_document.find(
            "tr:nth-child(2)>td:nth-child(6)"
        ).text()
        if company_name and trade_type:
            business = ""
            try:
                business_response = requests.post(
                    ThirdPartyApi.company_business,
                    data={  # The form fields of https://mopsov.twse.com.tw/mops/web/t05st03
                        "co_id": sid,
                        "queryName": "co_id",
                        "inpuType": "co_id",
                        "TYPEK": "all",
                        "encodeURIComponent": 1,
                        "firstin": True,
                        "step": 1,
                        "off": 1,
                    },
                    timeout=8,
                    verify=False,  # noqa: S501
                )
                business = (
                    PyQuery(business_response.text)("tr")
                    .filter(
                        lambda _, this: PyQuery(this)("th").text() == "主要經營業務"
                    )("td")
                    .text()
                )
            except Exception:
                logger.error(f"Failed to fetch business for {sid}")

            return {
                "name": str(company_name),
                "trade_type": trade_type,
                "security_type": SecurityType.classify(str(security_category), sid),
                "business": re.sub(r"\s+", "", str(business)),
            }
        else:
            raise UnknownStockIdError(f"Unknown Stock ID: {sid}")


class Company(Model):
    stock_id = CharField(max_length=32, primary_key=True)
    name = CharField(max_length=32)
    trade_type = CharField(max_length=4, choices=TradeType.CHOICES, null=True)
    security_type = CharField(max_length=16, choices=SecurityType.CHOICES, null=True)
    business = TextField(db_default="")

    objects = CompanyManager()

    class Meta:
        db_table = "company"

    def __str__(self) -> str:
        return f"{self.name}({self.stock_id})"


class StockInfo(CreateUpdateDateModel):
    company: Company = OneToOneField(  # type: ignore
        Company, on_delete=CASCADE, related_name="stock_info", db_index=True
    )
    date = DateField(db_index=True)
    quantity = PositiveBigIntegerField()
    close_price = FloatField()
    fluct_price = FloatField()

    class Meta:
        db_table = "stock_info"

    def __str__(self) -> str:
        return f"{self.company.pk}({self.date})"


class MarketIndexPerMinute(CreateUpdateDateModel):
    market = CharField(max_length=4, choices=TradeType.CHOICES)
    date = DateField()
    number = PositiveSmallIntegerField()
    price = FloatField()
    fluct_price = FloatField()

    class Meta:
        db_table = "market_index_per_minute"
        unique_together = [["market", "date", "number"]]


class StockPricePerMinute(CreateUpdateDateModel):
    company: Company = ForeignKey(  # type: ignore
        Company,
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
        unique_together = [["company", "date", "number"]]


class NowInMicroseconds(Func):
    """The database clock in microseconds since the Unix epoch."""

    template = "(EXTRACT(EPOCH FROM CLOCK_TIMESTAMP()) * 1000000)::bigint"
    output_field = BigIntegerField()


class MarketIndexHistory(CreateUpdateDateModel):
    market = CharField(max_length=4, choices=TradeType.CHOICES)
    date = DateField(db_index=True)
    close_price = FloatField()
    # The database default lets the previous release, which writes no revision,
    # keep storing closes between the migration and the restart of a deploy.
    revision = PositiveBigIntegerField(db_index=True, db_default=NowInMicroseconds())

    class Meta:
        db_table = "market_index_history"
        unique_together = [["market", "date"]]

    def __str__(self) -> str:
        return f"{self.market}({self.date})"


class History(CreateUpdateDateModel):
    company: Company = ForeignKey(  # type: ignore
        Company, on_delete=CASCADE, related_name="history", db_index=False
    )
    frequency = CharField(max_length=8, choices=Frequency.CHOICES)
    date = DateField(db_index=True)
    quantity = PositiveBigIntegerField()
    close_price = FloatField()

    class Meta:
        db_table = "history"
        unique_together = [["company", "frequency", "date"]]

    def __str__(self) -> str:
        return f"{self.company.pk}({self.date}-{self.frequency})"


class MaterialFact(CreateUpdateDateModel):
    company: Company = ForeignKey(  # type: ignore
        Company, on_delete=CASCADE, related_name="material_facts", db_index=False
    )
    date_time = DateTimeField()
    title = TextField(db_default="")
    description = TextField(db_default="")

    class Meta:
        db_table = "material_fact"
        unique_together = [["company", "date_time"]]

    def __str__(self) -> str:
        return f"{self.company.pk}({self.date_time})"

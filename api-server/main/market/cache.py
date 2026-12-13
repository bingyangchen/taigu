from datetime import date

from pydantic import BaseModel, ConfigDict

from main.core.cache import BaseCacheManager


class IntradayPricePoint(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    date: date
    price: float
    fluct_price: float


class IntradayPrices(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    data: dict[int, IntradayPricePoint]


class IntradayPricesCacheManager(BaseCacheManager[IntradayPrices]): ...

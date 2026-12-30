from typing import ClassVar


class Frequency:
    DAILY = "DAILY"
    WEEKLY = "WEEKLY"
    MONTHLY = "MONTHLY"
    CHOICES = ((DAILY, DAILY), (WEEKLY, WEEKLY), (MONTHLY, MONTHLY))


class Market:
    TSE = "tse"
    OTC = "otc"
    ALL = (TSE, OTC)
    CHOICES = ((TSE, TSE), (OTC, OTC))


# 13:30, counted in minutes after the 09:00 open.
MARKET_CLOSE_MINUTE = 270


class SecurityType:
    STOCK = "stock"
    ETF = "etf"
    BOND_ETF = "bond_etf"
    ACTIVE_BOND_ETF = "active_bond_etf"
    TDR = "tdr"
    REIT = "reit"
    ABS = "abs"
    ETN = "etn"
    ALL = (STOCK, ETF, BOND_ETF, ACTIVE_BOND_ETF, TDR, REIT, ABS, ETN)
    CHOICES = tuple((security_type, security_type) for security_type in ALL)

    # 有價證券別 as the listed and OTC lists write it. The lists also had ETF, handled
    # in classify(), and the warrant categories, which the security table leaves
    # out (MKT-R10).
    _CATEGORY_TO_SECURITY_TYPE: ClassVar[dict[str, str]] = {
        "股票": STOCK,
        "創新板": STOCK,
        "特別股": STOCK,
        "臺灣存託憑證(TDR)": TDR,
        "受益證券-不動產投資信託": REIT,
        "受益證券-資產基礎證券": ABS,
        "ETN": ETN,
    }

    @classmethod
    def classify(cls, category: str, sid: str) -> str | None:
        if category == "ETF":
            if sid[-1:] in ("B", "C"):
                return cls.BOND_ETF
            if sid[-1:] == "D":
                return cls.ACTIVE_BOND_ETF
            return cls.ETF
        return cls._CATEGORY_TO_SECURITY_TYPE.get(category)


class ThirdPartyApi:
    security_list: ClassVar[dict[str, str]] = {
        Market.TSE: "https://isin.twse.com.tw/isin/C_public.jsp?strMode=2",
        Market.OTC: "https://isin.twse.com.tw/isin/C_public.jsp?strMode=4",
    }
    company_business = "https://mopsov.twse.com.tw/mops/web/ajax_t05st03"
    realtime: ClassVar[dict[str, str]] = {
        # Allows 3 requests per 5 seconds.
        "stock": "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch="  # codespell:ignore
    }
    # Every stock's close on a past date
    daily_quotes_by_date: ClassVar[dict[str, str]] = {
        Market.TSE: "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX",
        Market.OTC: "https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes",
    }
    market_index_by_month: ClassVar[dict[str, str]] = {
        Market.TSE: "https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST",
        Market.OTC: "https://www.tpex.org.tw/www/zh-tw/indexInfo/inx",
    }
    material_fact: ClassVar[dict[str, str]] = {
        Market.TSE: "https://openapi.twse.com.tw/v1/opendata/t187ap04_L",
        Market.OTC: "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O",
    }

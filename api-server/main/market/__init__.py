class Frequency:
    DAILY = "DAILY"
    WEEKLY = "WEEKLY"
    MONTHLY = "MONTHLY"
    ALL = [DAILY, WEEKLY, MONTHLY]
    CHOICES = [(DAILY, DAILY), (WEEKLY, WEEKLY), (MONTHLY, MONTHLY)]


class TradeType:
    TSE = "tse"
    OTC = "otc"
    ALL = [TSE, OTC]
    CHOICES = [(TSE, TSE), (OTC, OTC)]
    TRADE_TYPE_ZH_ENG_MAP = {"上市": TSE, "上櫃": OTC}


class SecurityType:
    """The security types of MKT-R23; a stock without one is unclassified (`None`)."""

    STOCK = "stock"
    ETF = "etf"
    BOND_ETF = "bond_etf"
    ACTIVE_BOND_ETF = "active_bond_etf"
    TDR = "tdr"
    REIT = "reit"
    ABS = "abs"
    ETN = "etn"
    ALL = [STOCK, ETF, BOND_ETF, ACTIVE_BOND_ETF, TDR, REIT, ABS, ETN]
    CHOICES = [(security_type, security_type) for security_type in ALL]

    # The 有價證券別 of TWSE's ISIN lookup. ETF is classified by its stock ID too, so
    # it is not here.
    _CATEGORY_TO_SECURITY_TYPE = {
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
        """Maps a 有價證券別 and stock ID to a security type as MKT-R23 does."""
        if category == "ETF":
            if sid[-1:] in ("B", "C"):
                return cls.BOND_ETF
            if sid[-1:] == "D":
                return cls.ACTIVE_BOND_ETF
            return cls.ETF
        return cls._CATEGORY_TO_SECURITY_TYPE.get(category)


class ThirdPartyApi:
    company_info = "https://isin.twse.com.tw/isin/single_main.jsp?owncode="
    security_list = {  # Every security of a market, with its 有價證券別
        TradeType.TSE: "https://isin.twse.com.tw/isin/C_public.jsp?strMode=2",
        TradeType.OTC: "https://isin.twse.com.tw/isin/C_public.jsp?strMode=4",
    }
    company_business = "https://mopsov.twse.com.tw/mops/web/ajax_t05st03"
    realtime = {
        # Allows 3 requests per 5 seconds.
        "stock": "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch="  # codespell:ignore
    }
    single_day = {  # Daily Close Info
        TradeType.TSE: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
        TradeType.OTC: "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes",
    }
    daily_quotes_by_date = {  # Every stock's close on a past date
        TradeType.TSE: "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX",
        TradeType.OTC: "https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes",
    }
    material_fact = {
        TradeType.TSE: "https://openapi.twse.com.tw/v1/opendata/t187ap04_L",
        TradeType.OTC: "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap04_O",
    }


class UnknownStockIdError(Exception): ...

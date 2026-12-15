import json
import urllib.parse
from collections.abc import Callable

import requests

from main.billing.services.ecpay import generate_check_mac_value
from main.billing.tests.ecpay_stage import STAGE_ECPAY_CONFIG

ORDER_DISABLED_RTN_CODE = "90100149"
TERMINATION_FAILED_RTN_CODE = "10100050"
# What QueryCreditCardPeriodInfo returned for an unknown order in ECPay's stage
# environment.
_UNKNOWN_ORDER_QUERY_RTN_CODE = 10200047

# What QueryTradeInfo/V5 returned for a trade that never reached ECPay in ECPay's stage
# environment.
_UNKNOWN_TRADE_STATUS = "10200047"


class FakeEcpay:
    """
    Answers the requests EcpayClient posts to ECPay's periodic order APIs, so that
    tests go through the client's own handling of ECPay's responses and errors.
    """

    def __init__(self) -> None:
        self.trade_no_to_exec_log: dict[str, list[dict]] = {}
        self.trade_no_to_query_error: dict[str, Exception] = {}
        self.termination_error: Exception | None = None
        self.termination_rtn_code = "1"
        self.before_termination: Callable[[], None] | None = None
        self.queried_trade_nos: list[str] = []
        self.terminated_trade_nos: list[str] = []
        self.trade_no_to_trade_info: dict[str, dict] = {}
        self.trade_no_to_trade_query_error: dict[str, Exception] = {}
        self.trade_nos_refused_as_too_frequent: set[str] = set()
        self.trade_nos_with_wrong_check_mac_value: set[str] = set()
        self.trade_info_queried_trade_nos: list[str] = []
        self.called_apis: list[str] = []
        self.trade_no_to_answered_trade_no: dict[str, str] = {}

    def add_trade(
        self,
        merchant_trade_no: str,
        *,
        trade_status: str,
        payment_date: str = "",
        amount: int = 65,
    ) -> None:
        """A trade as QueryTradeInfo/V5 answers for it; TradeStatus 1 is paid."""
        self.trade_no_to_trade_info[merchant_trade_no] = {
            "TradeNo": f"T{merchant_trade_no}",
            "TradeAmt": str(amount),
            "TradeStatus": trade_status,
            "PaymentDate": payment_date,
        }

    def add_charge(
        self,
        merchant_trade_no: str,
        *,
        gwsr: str,
        process_date: str,
        amount: int = 65,
        rtn_code: int = 1,
    ) -> None:
        self.trade_no_to_exec_log.setdefault(merchant_trade_no, []).append(
            {
                "RtnCode": rtn_code,
                "amount": amount,
                "gwsr": int(gwsr),
                "process_date": process_date,
                "auth_code": "777777",
                "TradeNo": f"T{gwsr}",
            }
        )

    def post(self, url: str, *, data: dict, timeout: int) -> requests.Response:
        merchant_trade_no = data["MerchantTradeNo"]
        api = url.split("/Cashier/", 1)[1]
        self.called_apis.append(api)
        match api:
            case "QueryCreditCardPeriodInfo":
                self.queried_trade_nos.append(merchant_trade_no)
                if error := self.trade_no_to_query_error.get(merchant_trade_no):
                    raise error
                exec_log = self.trade_no_to_exec_log.get(merchant_trade_no)
                if exec_log is None:
                    return _make_response(
                        json.dumps({"RtnCode": _UNKNOWN_ORDER_QUERY_RTN_CODE})
                    )
                return _make_response(
                    json.dumps(
                        {
                            "MerchantID": data["MerchantID"],
                            "MerchantTradeNo": merchant_trade_no,
                            "RtnCode": 1,
                            "TotalSuccessTimes": sum(
                                entry["RtnCode"] == 1 for entry in exec_log
                            ),
                            "ExecStatus": "1",
                            "ExecLog": exec_log,
                        }
                    )
                )
            case "QueryTradeInfo/V5":
                return self._answer_trade_query(data)
            case "CreditCardPeriodAction":
                self.terminated_trade_nos.append(merchant_trade_no)
                if self.before_termination:
                    self.before_termination()
                if self.termination_error:
                    raise self.termination_error
                return _make_response(
                    urllib.parse.urlencode(
                        {
                            "MerchantID": data["MerchantID"],
                            "MerchantTradeNo": merchant_trade_no,
                            "RtnCode": self.termination_rtn_code,
                            "RtnMsg": "fake",
                        }
                    )
                )
            case path:
                raise AssertionError(f"Unexpected ECPay API: {path}")

    def _answer_trade_query(self, data: dict) -> requests.Response:
        merchant_trade_no = data["MerchantTradeNo"]
        self.trade_info_queried_trade_nos.append(merchant_trade_no)
        if merchant_trade_no in self.trade_nos_refused_as_too_frequent:
            return _make_response("Forbidden", status_code=403)
        if error := self.trade_no_to_trade_query_error.get(merchant_trade_no):
            raise error
        payload = {
            "MerchantID": data["MerchantID"],
            "MerchantTradeNo": self.trade_no_to_answered_trade_no.get(
                merchant_trade_no, merchant_trade_no
            ),
            "StoreID": "",
            "TradeNo": "",
            "TradeAmt": "65",
            "PaymentDate": "",
            "PaymentType": "Credit_CreditCard",
            "TradeStatus": _UNKNOWN_TRADE_STATUS,
            **self.trade_no_to_trade_info.get(merchant_trade_no, {}),
        }
        payload["CheckMacValue"] = (
            "WRONG"
            if merchant_trade_no in self.trade_nos_with_wrong_check_mac_value
            else generate_check_mac_value(
                payload, STAGE_ECPAY_CONFIG.hash_key, STAGE_ECPAY_CONFIG.hash_iv
            )
        )
        return _make_response(urllib.parse.urlencode(payload))


def _make_response(text: str, *, status_code: int = 200) -> requests.Response:
    response = requests.Response()
    response.status_code = status_code
    response._content = text.encode()
    return response

import hashlib
import hmac
import json
import logging
import urllib.parse
import uuid
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from http import HTTPStatus
from zoneinfo import ZoneInfo

import requests

from main.env import Env, env
from main.origins import get_public_api_origin, get_public_frontend_origin

TAIPEI = ZoneInfo("Asia/Taipei")
ECPAY_STAGE_AIO_URL = "https://payment-stage.ecpay.com.tw"
ECPAY_PROD_AIO_URL = "https://payment.ecpay.com.tw"

# CreditCardPeriodAction returns this for an order that is already disabled, which
# includes an order ECPay terminated on its own after six failed charges. In ECPay's
# stage environment, terminating an order a second time returned this code, and a
# query for that order then returned RtnCode 1 with ExecStatus "0".
_PERIODIC_ORDER_DISABLED_RTN_CODE = "90100149"

# RtnCode of a successful request or payment, in every ECPay API this client uses.
SUCCESS_RTN_CODE = "1"

# QueryTradeInfo's TradeStatus of a paid trade (https://developers.ecpay.com.tw/2890/).
_PAID_TRADE_STATUS = "1"

# What AioCheckOut's ReturnURL and OrderResultURL send as RtnCode while the payment
# result is still awaiting confirmation (交易付款結果待確認中, https://developers.ecpay.com.tw/2878/).
_AWAITING_CONFIRMATION_RTN_CODE = "10300066"

# ECPay writes payment times as Taiwan time without a time zone.
_PAYMENT_DATE_FORMAT = "%Y/%m/%d %H:%M:%S"

# (connect, read) seconds. Stopping auto-renewal in the waiting period calls ECPay
# twice in a row, and both calls must end within gunicorn's 30-second worker timeout,
# so that the view can still answer with BILL-R23's error message.
_CASHIER_REQUEST_TIMEOUT = (5, 8)


class EcpayApiError(Exception):
    def __init__(
        self,
        message: str,
        *,
        trans_code: int | None = None,
        rtn_code: int | None = None,
    ) -> None:
        self.trans_code = trans_code
        self.rtn_code = rtn_code
        super().__init__(message)


class EcpayUnavailableError(EcpayApiError):
    """
    ECPay could not be reached, timed out, or failed on its side, so the same call
    can succeed later without anyone acting.
    """


def log_ecpay_error(
    logger: logging.Logger,
    error: EcpayApiError,
    message: str,
    *args: object,
    is_overdue: bool = False,
) -> None:
    """
    Only an EcpayUnavailableError has a cause that goes away without anyone acting,
    unless it has kept the work from being done for so long that the work is overdue.
    Every other error comes from how the backend calls ECPay or reads its answer, so
    the same calls keep failing until someone fixes it.
    """
    is_temporary = isinstance(error, EcpayUnavailableError) and not is_overdue
    level = logging.WARNING if is_temporary else logging.ERROR
    logger.log(level, message, *args, exc_info=error)


class EcpayRateLimitedError(EcpayApiError):
    """
    ECPay answers 403 to a merchant that calls QueryTradeInfo too often, and refuses
    its calls for the next 30 minutes (https://developers.ecpay.com.tw/2890/).
    BILL-R29 limits the daily queries so that they stay below this, so a 403 means
    that limit no longer holds and the next day's queries will be refused too.
    """


class EcpayPaymentOutcome(StrEnum):
    PAID = "paid"
    FAILED = "failed"
    AWAITING_CONFIRMATION = "awaiting_confirmation"
    UNPAID = "unpaid"


@dataclass(frozen=True)
class EcpayPaymentResult:
    """
    The result of a first payment, whichever way the backend learned it: a ReturnURL
    callback, the browser's OrderResultURL post, or a QueryTradeInfo query (BILL-R14).
    The fields hold ECPay's values as sent, which only the caller can judge.
    """

    merchant_id: str | None
    merchant_trade_no: str | None
    outcome: EcpayPaymentOutcome
    message: str
    trade_no: str | None
    amount: str | None
    payment_date: str | None
    raw: dict


@dataclass(frozen=True)
class EcpayPeriodicCharge:
    gwsr: str
    amount: int
    exec_log_entry: dict


@dataclass(frozen=True)
class EcpayPeriodicOrder:
    total_success_times: int
    latest_successful_charge: EcpayPeriodicCharge | None


@dataclass(frozen=True)
class EcpayConfig:
    merchant_id: str
    hash_key: str
    hash_iv: str
    aio_base_url: str


def get_ecpay_config() -> EcpayConfig:
    is_prod = env.ENV == Env.PROD
    return EcpayConfig(
        merchant_id=env.ECPAY_MERCHANT_ID,
        hash_key=env.ECPAY_HASH_KEY,
        hash_iv=env.ECPAY_HASH_IV,
        aio_base_url=ECPAY_PROD_AIO_URL if is_prod else ECPAY_STAGE_AIO_URL,
    )


def generate_merchant_trade_no(prefix: str) -> str:
    return f"{prefix}{uuid.uuid4().hex}"[:20]


def ecpay_url_encode(value: str) -> str:
    encoded = urllib.parse.quote_plus(value, safe="").lower()
    replacements = {
        "%2d": "-",
        "%5f": "_",
        "%2e": ".",
        "%21": "!",
        "%2a": "*",
        "%28": "(",
        "%29": ")",
    }
    for source, target in replacements.items():
        encoded = encoded.replace(source, target)
    return encoded


def generate_check_mac_value(params: dict, hash_key: str, hash_iv: str) -> str:
    filtered = {
        key: "" if value is None else str(value)
        for key, value in params.items()
        if key != "CheckMacValue"
    }
    sorted_items = sorted(filtered.items(), key=lambda item: item[0].lower())
    raw = (
        f"HashKey={hash_key}&"
        + "&".join(f"{key}={value}" for key, value in sorted_items)
        + f"&HashIV={hash_iv}"
    )
    return hashlib.sha256(ecpay_url_encode(raw).encode("utf-8")).hexdigest().upper()


def verify_check_mac_value(params: dict, hash_key: str, hash_iv: str) -> bool:
    received = str(params.get("CheckMacValue", "")).upper()
    if not received:
        return False
    expected = generate_check_mac_value(params, hash_key, hash_iv)
    return hmac.compare_digest(expected, received)


def parse_payment_date(value: str) -> datetime:
    return datetime.strptime(value, _PAYMENT_DATE_FORMAT).replace(tzinfo=TAIPEI)


def parse_aio_payment_result(data: dict, config: EcpayConfig) -> EcpayPaymentResult:
    """
    Reads what ECPay posts to ReturnURL or, through the browser, to OrderResultURL.
    In ECPay's stage environment, OrderResultURL received the same fields as the
    ReturnURL callback, and its CheckMacValue verified with the merchant's HashKey
    and HashIV.
    """
    if not verify_check_mac_value(data, config.hash_key, config.hash_iv):
        raise ValueError("Invalid CheckMacValue")
    rtn_code = str(data.get("RtnCode"))
    if rtn_code == SUCCESS_RTN_CODE:
        outcome = EcpayPaymentOutcome.PAID
    elif rtn_code == _AWAITING_CONFIRMATION_RTN_CODE:
        outcome = EcpayPaymentOutcome.AWAITING_CONFIRMATION
    else:
        outcome = EcpayPaymentOutcome.FAILED
    return EcpayPaymentResult(
        merchant_id=data.get("MerchantID"),
        merchant_trade_no=data.get("MerchantTradeNo"),
        outcome=outcome,
        message=str(data.get("RtnMsg", "")),
        trade_no=data.get("TradeNo"),
        amount=data.get("TradeAmt"),
        payment_date=data.get("PaymentDate"),
        raw=data,
    )


def get_aio_return_url() -> str:
    return f"{get_public_api_origin()}/api/billing/ecpay/return"


def get_aio_period_return_url() -> str:
    return f"{get_public_api_origin()}/api/billing/ecpay/period-return"


def get_ecpay_checkout_result_url() -> str:
    return f"{get_public_frontend_origin()}/settings/current-plan?checkout=ecpay"


def get_aio_order_result_url() -> str:
    return f"{get_public_api_origin()}/api/billing/ecpay/order-result"


class EcpayClient:
    def __init__(self) -> None:
        self.config = get_ecpay_config()

    def build_aio_periodic_checkout_form(
        self,
        *,
        user_id: object,
        merchant_trade_no: str,
        amount: int,
        billing_interval: str,
        return_url: str,
        period_return_url: str,
        order_result_url: str,
    ) -> dict:
        # Ref: https://developers.ecpay.com.tw/2868/
        period_type = "Y" if billing_interval == "year" else "M"
        exec_times = 99 if period_type == "Y" else 999
        params = {
            "MerchantID": self.config.merchant_id,
            "MerchantTradeNo": merchant_trade_no,
            "MerchantTradeDate": datetime.now(TAIPEI).strftime("%Y/%m/%d %H:%M:%S"),
            "PaymentType": "aio",
            "TotalAmount": amount,
            "TradeDesc": "Taigu Standard subscription",
            "ItemName": "Taigu Standard",
            "ReturnURL": return_url,
            "ChoosePayment": "Credit",
            "EncryptType": 1,
            "PeriodAmount": amount,
            "PeriodType": period_type,
            "Frequency": 1,
            "ExecTimes": exec_times,
            "PeriodReturnURL": period_return_url,
            "OrderResultURL": order_result_url,
            "CustomField1": str(user_id),
        }
        params["CheckMacValue"] = generate_check_mac_value(
            params, self.config.hash_key, self.config.hash_iv
        )
        return {
            "action_url": f"{self.config.aio_base_url}/Cashier/AioCheckOut/V5",
            "params": params,
        }

    def cancel_aio_periodic_order(self, *, merchant_trade_no: str) -> None:
        # Ref: https://developers.ecpay.com.tw/2900/
        response_text = self._post_cashier_request(
            "CreditCardPeriodAction",
            {"MerchantTradeNo": merchant_trade_no, "Action": "Cancel"},
        )
        payload = dict(urllib.parse.parse_qsl(response_text, keep_blank_values=True))
        if str(payload.get("RtnCode")) not in {
            SUCCESS_RTN_CODE,
            _PERIODIC_ORDER_DISABLED_RTN_CODE,
        }:
            raise EcpayApiError(payload.get("RtnMsg") or "ECPay period action error")

    def query_aio_periodic_order(self, *, merchant_trade_no: str) -> EcpayPeriodicOrder:
        # Ref: https://developers.ecpay.com.tw/2892/
        response_text = self._post_cashier_request(
            "QueryCreditCardPeriodInfo", {"MerchantTradeNo": merchant_trade_no}
        )
        try:
            payload = json.loads(response_text)
            if str(payload.get("RtnCode")) != SUCCESS_RTN_CODE:
                raise EcpayApiError(payload.get("RtnMsg") or "ECPay period query error")
            successful_charges = [
                entry
                for entry in payload["ExecLog"]
                if str(entry["RtnCode"]) == SUCCESS_RTN_CODE
            ]
            latest_charge = max(
                successful_charges,
                key=lambda entry: entry["process_date"],
                default=None,
            )
            return EcpayPeriodicOrder(
                total_success_times=int(payload["TotalSuccessTimes"]),
                latest_successful_charge=(
                    EcpayPeriodicCharge(
                        gwsr=str(latest_charge["gwsr"]),
                        amount=int(latest_charge["amount"]),
                        exec_log_entry=latest_charge,
                    )
                    if latest_charge
                    else None
                ),
            )
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise EcpayApiError("Malformed ECPay periodic order info") from error

    def query_aio_trade(self, *, merchant_trade_no: str) -> EcpayPaymentResult:
        # Ref: https://developers.ecpay.com.tw/2890/
        # BILL-R29 asks this API rather than QueryCreditCardPeriodInfo, whose JSON
        # answer has no CheckMacValue to prove it came from ECPay, and which answered
        # an opened but unpaid trade with the same RtnCode 10200047 as a trade that
        # never reached ECPay in its stage environment. See
        # docs/plans/archive/0024-first-payment-reconciliation.md.
        response_text = self._post_cashier_request(
            "QueryTradeInfo/V5", {"MerchantTradeNo": merchant_trade_no}
        )
        payload = dict(urllib.parse.parse_qsl(response_text, keep_blank_values=True))

        # The response is signed like a callback. In ECPay's stage environment, the
        # CheckMacValue of a response verified with the merchant's HashKey and HashIV.
        if not verify_check_mac_value(
            payload, self.config.hash_key, self.config.hash_iv
        ):
            raise EcpayApiError("Invalid CheckMacValue in ECPay trade info")
        if payload.get("MerchantTradeNo") != merchant_trade_no:
            raise EcpayApiError("ECPay trade info is for another trade")

        # TradeStatus is 0 for a payment page that was opened but not paid, and that
        # trade already has a TradeNo in ECPay's stage environment, so only
        # TradeStatus tells a paid trade apart.
        return EcpayPaymentResult(
            merchant_id=payload.get("MerchantID"),
            merchant_trade_no=payload.get("MerchantTradeNo"),
            outcome=(
                EcpayPaymentOutcome.PAID
                if payload.get("TradeStatus") == _PAID_TRADE_STATUS
                else EcpayPaymentOutcome.UNPAID
            ),
            message=f"TradeStatus {payload.get('TradeStatus')}",
            trade_no=payload.get("TradeNo"),
            amount=payload.get("TradeAmt"),
            payment_date=payload.get("PaymentDate"),
            raw=payload,
        )

    def _post_cashier_request(self, path: str, params: dict) -> str:
        params = {
            "MerchantID": self.config.merchant_id,
            **params,
            "TimeStamp": int(datetime.now(TAIPEI).timestamp()),
        }
        params["CheckMacValue"] = generate_check_mac_value(
            params, self.config.hash_key, self.config.hash_iv
        )
        try:
            response = requests.post(
                f"{self.config.aio_base_url}/Cashier/{path}",
                data=params,
                timeout=_CASHIER_REQUEST_TIMEOUT,
            )
            if response.status_code == HTTPStatus.FORBIDDEN:
                raise EcpayRateLimitedError("ECPay refused calls that came too often")
            response.raise_for_status()
        except requests.exceptions.SSLError as error:
            # Such as an outdated CA bundle, which fails every call until it is fixed.
            raise EcpayApiError(f"ECPay request failed: {error}") from error
        except (
            requests.ConnectionError,
            requests.Timeout,
            requests.exceptions.ChunkedEncodingError,
        ) as error:
            raise EcpayUnavailableError(f"ECPay request failed: {error}") from error
        except requests.HTTPError as error:
            if response.status_code >= HTTPStatus.INTERNAL_SERVER_ERROR:
                raise EcpayUnavailableError(f"ECPay request failed: {error}") from error
            raise EcpayApiError(f"ECPay request failed: {error}") from error
        except requests.RequestException as error:
            raise EcpayApiError(f"ECPay request failed: {error}") from error
        return response.text

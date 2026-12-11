from types import SimpleNamespace

import pytest
import requests
from django.test import RequestFactory

from main.account import OAuthOrganization
from main.account.models import User
from main.billing import views
from main.billing.models import (
    BillingInterval,
    BillingProfile,
    PaymentStatus,
    Plan,
    SubscriptionPayment,
    SubscriptionStatus,
)
from main.billing.services.ecpay import (
    EcpayApiError,
    EcpayClient,
    generate_check_mac_value,
    generate_merchant_trade_no,
    get_aio_order_result_url,
    get_ecpay_checkout_result_url,
    verify_check_mac_value,
)
from main.billing.services.entitlements import serialize_entitlements
from main.billing.tests.ecpay_stage import STAGE_ECPAY_CONFIG


class ConfiguredEcpayClient(EcpayClient):
    def __init__(self) -> None:
        self.config = STAGE_ECPAY_CONFIG


def test_generate_merchant_trade_no() -> None:
    trade_no = generate_merchant_trade_no("B")

    assert trade_no.startswith("B")
    assert len(trade_no) == 20
    assert trade_no.isalnum()


def test_ecpay_check_mac_value_round_trip() -> None:
    data = {
        "MerchantID": "3002607",
        "MerchantTradeNo": "S123",
        "MerchantTradeDate": "2026/06/02 10:00:00",
        "PaymentType": "aio",
        "TotalAmount": 65,
        "TradeDesc": "Taigu Standard subscription",
        "ItemName": "Taigu Standard",
        "ReturnURL": "https://local.taigu.tw/api/billing/ecpay/return",
        "ChoosePayment": "Credit",
        "EncryptType": 1,
    }

    data["CheckMacValue"] = generate_check_mac_value(
        data, "pwFHCqoQZGmho4w6", "EkRm7iFT261dpevs"
    )

    assert verify_check_mac_value(data, "pwFHCqoQZGmho4w6", "EkRm7iFT261dpevs")


@pytest.mark.scenario("BILL-R19.1")
def test_checkout_result_url_flags_ecpay_checkout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "main.billing.services.ecpay.get_public_frontend_origin",
        lambda: "https://local.taigu.tw",
    )

    assert (
        get_ecpay_checkout_result_url()
        == "https://local.taigu.tw/settings/current-plan?checkout=ecpay"
    )


def test_aio_order_result_url_uses_api_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "main.billing.services.ecpay.get_public_api_origin",
        lambda: "https://local.taigu.tw",
    )

    assert (
        get_aio_order_result_url()
        == "https://local.taigu.tw/api/billing/ecpay/order-result"
    )


def test_periodic_checkout_uses_aio_periodic_fields() -> None:
    client = ConfiguredEcpayClient()

    checkout = client.build_aio_periodic_checkout_form(
        user_id="user-id",
        merchant_trade_no="S123",
        amount=65,
        billing_interval="month",
        return_url="https://local.taigu.tw/api/billing/ecpay/return",
        period_return_url="https://local.taigu.tw/api/billing/ecpay/period-return",
        order_result_url="https://local.taigu.tw/settings/current-plan",
    )

    params = checkout["params"]
    assert checkout["action_url"] == (
        "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5"
    )
    assert params["MerchantTradeNo"] == "S123"
    assert params["ChoosePayment"] == "Credit"
    assert params["PeriodType"] == "M"
    assert params["Frequency"] == 1
    assert params["ExecTimes"] == 999
    assert verify_check_mac_value(params, client.config.hash_key, client.config.hash_iv)


def test_ecpay_return_acks_invalid_payload() -> None:
    request = RequestFactory().post(
        "/api/billing/ecpay/return", data=b"{", content_type="application/json"
    )

    response = views.ecpay_return(request)

    assert response.status_code == 200
    assert response.content == b"1|OK"


def test_ecpay_return_acks_missing_merchant_trade_no(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        views,
        "get_ecpay_config",
        lambda: SimpleNamespace(hash_key="hash-key", hash_iv="hash-iv"),
    )
    monkeypatch.setattr(views, "verify_check_mac_value", lambda *args: True)
    request = RequestFactory().post("/api/billing/ecpay/return", data={})

    response = views.ecpay_return(request)

    assert response.status_code == 200
    assert response.content == b"1|OK"


def test_ecpay_return_acks_unknown_merchant_trade_no(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        views,
        "get_ecpay_config",
        lambda: SimpleNamespace(hash_key="hash-key", hash_iv="hash-iv"),
    )
    monkeypatch.setattr(views, "verify_check_mac_value", lambda *args: True)
    monkeypatch.setattr(
        views.SubscriptionPayment.objects,
        "get",
        lambda **kwargs: (_ for _ in ()).throw(
            views.SubscriptionPayment.DoesNotExist()
        ),
    )
    request = RequestFactory().post(
        "/api/billing/ecpay/return", data={"MerchantTradeNo": "X123", "RtnCode": "1"}
    )

    response = views.ecpay_return(request)

    assert response.status_code == 200
    assert response.content == b"1|OK"


def test_ecpay_return_requests_retry_when_processing_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        views,
        "get_ecpay_config",
        lambda: SimpleNamespace(hash_key="hash-key", hash_iv="hash-iv"),
    )
    monkeypatch.setattr(views, "verify_check_mac_value", lambda *args: True)
    monkeypatch.setattr(
        views.SubscriptionPayment.objects,
        "get",
        lambda **kwargs: (_ for _ in ()).throw(RuntimeError("database unavailable")),
    )
    request = RequestFactory().post(
        "/api/billing/ecpay/return", data={"MerchantTradeNo": "S123", "RtnCode": "1"}
    )

    response = views.ecpay_return(request)

    assert response.status_code == 200
    assert response.content == b"0|ERROR"


@pytest.mark.scenario("BILL-R19.1")
def test_ecpay_order_result_redirects_to_checkout_result(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        views,
        "get_ecpay_checkout_result_url",
        lambda: "https://local.taigu.tw/settings/current-plan?checkout=ecpay",
    )
    request = RequestFactory().post(
        "/api/billing/ecpay/order-result", data={"MerchantTradeNo": "S123"}
    )

    response = views.ecpay_order_result(request)

    assert response.status_code == 303
    assert (
        response["Location"]
        == "https://local.taigu.tw/settings/current-plan?checkout=ecpay"
    )


def test_periodic_order_http_error_raises_ecpay_api_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """
    Callers treat EcpayApiError as ECPay being unavailable (BILL-R22, BILL-R23), so
    an HTTP error must not escape as another exception.
    """
    response = requests.Response()
    response.status_code = 503
    monkeypatch.setattr(
        "main.billing.services.ecpay.requests.post", lambda *args, **kwargs: response
    )

    with pytest.raises(EcpayApiError):
        ConfiguredEcpayClient().cancel_aio_periodic_order(merchant_trade_no="S123")


@pytest.mark.django_db
@pytest.mark.scenario("BILL-R16.1")
def test_ecpay_return_with_wrong_check_mac_value_leaves_payment_unpaid(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(views, "get_ecpay_config", lambda: STAGE_ECPAY_CONFIG)
    user = User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="oauth-id",
        email="test@example.com",
        username="Test User",
    )
    BillingProfile.objects.create(
        user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
    )
    payment = SubscriptionPayment.objects.create(
        user=user,
        provider_request_id="S123",
        plan=Plan.STANDARD,
        billing_interval=BillingInterval.MONTH,
        amount=65,
        status=PaymentStatus.PENDING,
    )
    data = {
        "MerchantID": STAGE_ECPAY_CONFIG.merchant_id,
        "MerchantTradeNo": payment.provider_request_id,
        "RtnCode": "1",
        "TradeNo": "ecpay-trade-no",
        "TradeAmt": "65",
        "CheckMacValue": "WRONG",
    }
    request = RequestFactory().post("/api/billing/ecpay/return", data=data)

    response = views.ecpay_return(request)

    payment.refresh_from_db()
    assert response.content == b"1|OK"
    assert payment.status == PaymentStatus.PENDING
    assert BillingProfile.objects.get(user=user).subscription_status == (
        SubscriptionStatus.CANCELED
    )
    assert serialize_entitlements(user)["plan"] == Plan.FREE

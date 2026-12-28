import json
from datetime import datetime, timedelta

import pytest
import requests
from django.http import HttpResponse
from django.test import Client, RequestFactory
from django.utils import timezone
from pytest_django.fixtures import SettingsWrapper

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
    EcpayUnavailableError,
    generate_check_mac_value,
    generate_merchant_trade_no,
    get_aio_order_result_url,
    get_ecpay_checkout_result_url,
    verify_check_mac_value,
)
from main.billing.services.entitlements import serialize_entitlements
from main.billing.tests.ecpay_stage import STAGE_ECPAY_CONFIG
from main.billing.tests.profiles import (
    create_trialing_profile,
    create_unsubscribed_profile,
)
from main.core.tests.clock import TAIPEI, freeze_time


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


@pytest.mark.django_db
@pytest.mark.usefixtures("stage_config")
class TestApiVersionCheckIsSkipped:
    @pytest.fixture(autouse=True)
    def require_api_version(self, settings: SettingsWrapper) -> None:
        settings.MIN_API_VERSION = 1

    @pytest.mark.scenario("UPDATE-R3.4")
    def test_payment_notice_starts_the_standard_plan(self) -> None:
        user = _create_user()
        create_unsubscribed_profile(user)
        payment = _create_checkout(user)
        assert serialize_entitlements(user)["plan"] == Plan.FREE

        response = Client().post(
            "/api/billing/ecpay/return", data=_make_ecpay_post(payment)
        )

        assert response.content == b"1|OK"
        assert serialize_entitlements(user)["plan"] == Plan.STANDARD

    def test_checkout_result_reaches_the_plan_page(self) -> None:
        _assert_redirected_to_plan_page(
            Client().post("/api/billing/ecpay/order-result")
        )

    def test_renewal_notice_reaches_the_view(self) -> None:
        response = Client().post("/api/billing/ecpay/period-return")

        assert response.status_code == 200


def test_ecpay_return_acks_invalid_payload() -> None:
    request = RequestFactory().post(
        "/api/billing/ecpay/return", data=b"{", content_type="application/json"
    )

    response = views.ecpay_return(request)

    assert response.status_code == 200
    assert response.content == b"1|OK"


def _sign(data: dict) -> dict:
    return {
        **data,
        "CheckMacValue": generate_check_mac_value(
            data, STAGE_ECPAY_CONFIG.hash_key, STAGE_ECPAY_CONFIG.hash_iv
        ),
    }


def _make_ecpay_post(payment: SubscriptionPayment, **fields: str) -> dict:
    """What ECPay posts to ReturnURL and OrderResultURL, as seen in its stage."""
    return _sign(
        {
            "MerchantID": STAGE_ECPAY_CONFIG.merchant_id,
            "MerchantTradeNo": payment.provider_request_id,
            "StoreID": "",
            "RtnCode": "1",
            "RtnMsg": "交易成功",
            "TradeNo": "2610211000001",
            "TradeAmt": str(payment.amount),
            "PaymentDate": timezone.localtime(payment.created_at).strftime(
                "%Y/%m/%d %H:%M:%S"
            ),
            "PaymentType": "Credit_CreditCard",
            "PaymentTypeChargeFee": "1",
            "TradeDate": timezone.localtime(payment.created_at).strftime(
                "%Y/%m/%d %H:%M:%S"
            ),
            "SimulatePaid": "0",
            "CustomField1": str(payment.user_id),
            "CustomField2": "",
            "CustomField3": "",
            "CustomField4": "",
            **fields,
        }
    )


def _create_user() -> User:
    return User.objects.create_user(
        oauth_org=OAuthOrganization.GOOGLE,
        oauth_id="oauth-id",
        email="test@example.com",
        username="Test User",
    )


def _create_trialing_user_with_checkout() -> tuple[User, SubscriptionPayment]:
    user = _create_user()
    create_trialing_profile(user, trial_ends_at=timezone.now() + timedelta(days=9))
    return user, _create_checkout(user)


def _create_checkout(user: User) -> SubscriptionPayment:
    return SubscriptionPayment.objects.create(
        user=user,
        provider_request_id=generate_merchant_trade_no("S"),
        plan=Plan.STANDARD,
        billing_interval=BillingInterval.MONTH,
        amount=65,
    )


def _post_order_result(data: dict) -> HttpResponse:
    return views.ecpay_order_result(
        RequestFactory().post("/api/billing/ecpay/order-result", data=data)
    )


def _get_billing(user: User) -> dict:
    request = RequestFactory().get("/api/billing/subscription")
    request.user = user
    return json.loads(views._get_subscription.__wrapped__(request).content)


@pytest.fixture
def stage_config(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(views, "get_ecpay_config", lambda: STAGE_ECPAY_CONFIG)
    monkeypatch.setattr(
        views,
        "get_ecpay_checkout_result_url",
        lambda: "https://local.taigu.tw/settings/current-plan?checkout=ecpay",
    )


def _assert_redirected_to_plan_page(response: HttpResponse) -> None:
    assert response.status_code == 303
    assert (
        response["Location"]
        == "https://local.taigu.tw/settings/current-plan?checkout=ecpay"
    )


@pytest.mark.django_db
@pytest.mark.usefixtures("stage_config")
class TestEcpayReturn:
    def test_success_starts_subscription(self) -> None:
        user, payment = _create_trialing_user_with_checkout()

        response = views.ecpay_return(
            RequestFactory().post(
                "/api/billing/ecpay/return", data=_make_ecpay_post(payment)
            )
        )

        assert response.content == b"1|OK"
        assert serialize_entitlements(user)["status"] == SubscriptionStatus.ACTIVE

    @pytest.mark.scenario("BILL-R15.4")
    def test_result_awaiting_confirmation_is_not_a_failure(self) -> None:
        user, payment = _create_trialing_user_with_checkout()
        data = _make_ecpay_post(
            payment, RtnCode="10300066", RtnMsg="交易付款結果待確認中"
        )

        response = views.ecpay_return(
            RequestFactory().post("/api/billing/ecpay/return", data=data)
        )

        payment.refresh_from_db()
        assert response.content == b"1|OK"
        assert payment.status == PaymentStatus.PENDING
        assert serialize_entitlements(user)["status"] == SubscriptionStatus.TRIALING

    def test_acks_unknown_merchant_trade_no(self) -> None:
        _, payment = _create_trialing_user_with_checkout()
        data = _make_ecpay_post(payment, MerchantTradeNo="X123")

        response = views.ecpay_return(
            RequestFactory().post("/api/billing/ecpay/return", data=data)
        )

        assert response.content == b"1|OK"

    def test_requests_retry_when_processing_fails(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        _, payment = _create_trialing_user_with_checkout()

        def fail(*args: object, **kwargs: object) -> None:
            raise RuntimeError("database unavailable")

        monkeypatch.setattr(views, "record_payment_result", fail)

        response = views.ecpay_return(
            RequestFactory().post(
                "/api/billing/ecpay/return", data=_make_ecpay_post(payment)
            )
        )

        assert response.content == b"0|ERROR"


@pytest.mark.django_db
@pytest.mark.usefixtures("stage_config")
class TestEcpayOrderResult:
    @pytest.mark.scenario("BILL-R19.1")
    def test_failure_is_recorded_before_the_plan_page(self) -> None:
        user, payment = _create_trialing_user_with_checkout()

        response = _post_order_result(
            _make_ecpay_post(payment, RtnCode="10100248", RtnMsg="拒絕交易")
        )

        _assert_redirected_to_plan_page(response)
        billing = _get_billing(user)
        assert billing["last_checkout_status"] == PaymentStatus.FAILED
        assert billing["subscription"]["status"] == SubscriptionStatus.TRIALING

    @pytest.mark.scenario("BILL-R19.2")
    def test_success_is_recorded_before_the_plan_page(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, datetime(2026, 10, 21, 9, 58, tzinfo=TAIPEI))
        user, payment = _create_trialing_user_with_checkout()
        freeze_time(monkeypatch, datetime(2026, 10, 21, 10, 0, 5, tzinfo=TAIPEI))

        response = _post_order_result(
            _make_ecpay_post(payment, PaymentDate="2026/10/21 10:00:00")
        )

        _assert_redirected_to_plan_page(response)
        profile = BillingProfile.objects.get(user=user)
        assert profile.subscription_status == SubscriptionStatus.ACTIVE
        assert profile.current_period_ends_at == datetime(
            2026, 11, 21, 10, 0, tzinfo=TAIPEI
        )
        assert _get_billing(user)["last_checkout_status"] == PaymentStatus.PAID

    @pytest.mark.scenario("BILL-R19.3")
    def test_result_with_wrong_check_mac_value_is_ignored(self) -> None:
        user, payment = _create_trialing_user_with_checkout()
        data = {**_make_ecpay_post(payment), "CheckMacValue": "WRONG"}

        response = _post_order_result(data)

        _assert_redirected_to_plan_page(response)
        payment.refresh_from_db()
        assert payment.status == PaymentStatus.PENDING
        assert _get_billing(user)["subscription"]["status"] == (
            SubscriptionStatus.TRIALING
        )

    @pytest.mark.scenario("BILL-R19.4")
    def test_forged_failure_leaves_latest_checkout_unfailed(self) -> None:
        user, earlier = _create_trialing_user_with_checkout()
        earlier.status = PaymentStatus.FAILED
        earlier.save()
        latest = _create_checkout(user)
        data = {
            **_make_ecpay_post(latest, RtnCode="10100248"),
            "CheckMacValue": "WRONG",
        }

        response = _post_order_result(data)

        _assert_redirected_to_plan_page(response)
        assert _get_billing(user)["last_checkout_status"] == PaymentStatus.PENDING

    def test_acts_on_the_signed_payment_not_the_logged_in_user(self) -> None:
        """
        The endpoint takes cross-site posts, so a post that another site makes the
        browser send can only record what ECPay signed, for whoever owns it.
        """
        owner, payment = _create_trialing_user_with_checkout()
        visitor = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="visitor-oauth-id",
            email="visitor@example.com",
            username="Visitor",
        )
        create_trialing_profile(visitor, trial_ends_at=timezone.now() + timedelta(9))
        request = RequestFactory().post(
            "/api/billing/ecpay/order-result", data=_make_ecpay_post(payment)
        )
        request.user = visitor

        views.ecpay_order_result(request)

        assert serialize_entitlements(owner)["status"] == SubscriptionStatus.ACTIVE
        assert serialize_entitlements(visitor)["status"] == (
            SubscriptionStatus.TRIALING
        )

    def test_post_without_fields_still_goes_to_the_plan_page(self) -> None:
        _assert_redirected_to_plan_page(_post_order_result({}))


@pytest.mark.parametrize(
    ("answer", "expected_error"),
    [
        (requests.Timeout(), EcpayUnavailableError),
        (requests.ConnectionError(), EcpayUnavailableError),
        (requests.exceptions.ChunkedEncodingError(), EcpayUnavailableError),
        (requests.TooManyRedirects(), EcpayApiError),
        (requests.exceptions.SSLError(), EcpayApiError),
        (503, EcpayUnavailableError),
        (400, EcpayApiError),
    ],
)
def test_failed_request_raises_ecpay_api_error(
    monkeypatch: pytest.MonkeyPatch,
    answer: Exception | int,
    expected_error: type[EcpayApiError],
) -> None:
    """
    Callers keep the current state on any EcpayApiError (BILL-R22, BILL-R23), so a
    failed request must not escape as another exception. Only a failure whose cause
    goes away on its own is an EcpayUnavailableError, which is logged as a warning.
    """

    def post(*args: object, **kwargs: object) -> requests.Response:
        if isinstance(answer, Exception):
            raise answer
        response = requests.Response()
        response.status_code = answer
        return response

    monkeypatch.setattr("main.billing.services.ecpay.requests.post", post)

    with pytest.raises(EcpayApiError) as error_info:
        ConfiguredEcpayClient().cancel_aio_periodic_order(merchant_trade_no="S123")

    assert type(error_info.value) is expected_error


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

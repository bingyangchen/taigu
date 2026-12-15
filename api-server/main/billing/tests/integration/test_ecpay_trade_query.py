import pytest
import requests

from main.account.models import User
from main.billing.services.ecpay import EcpayClient, EcpayPaymentOutcome
from main.billing.services.subscription import create_subscription_checkout
from main.billing.tests.ecpay_stage import STAGE_ECPAY_CONFIG


@pytest.mark.django_db
@pytest.mark.scenario("BILL-R29.3")
def test_ecpay_stage_answers_unpaid_for_an_opened_payment_page(
    user: User, monkeypatch: pytest.MonkeyPatch
) -> None:
    """
    Only ECPay can tell what QueryTradeInfo answers for a payment page that was
    opened but not paid, and whether its CheckMacValue verifies; the client raises
    EcpayApiError when it does not.
    """
    monkeypatch.setattr(
        "main.billing.services.ecpay.get_ecpay_config", lambda: STAGE_ECPAY_CONFIG
    )
    form = create_subscription_checkout(user=user, interval="month")
    requests.post(
        form["action_url"], data=form["params"], timeout=30
    ).raise_for_status()

    result = EcpayClient().query_aio_trade(
        merchant_trade_no=form["params"]["MerchantTradeNo"]
    )

    assert result.outcome == EcpayPaymentOutcome.UNPAID
    assert result.raw["TradeStatus"] == "0"

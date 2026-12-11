import pytest
import requests
from _pytest.monkeypatch import MonkeyPatch

from main.account.models import User
from main.billing.services.subscription import create_subscription_checkout
from main.billing.tests.unit.fake_ecpay import STAGE_ECPAY_CONFIG


@pytest.mark.django_db
@pytest.mark.scenario("BILL-R13.2")
def test_ecpay_stage_shows_credit_card_page_for_checkout_form(
    user: User, monkeypatch: MonkeyPatch
) -> None:
    """
    Posts the checkout form as the plan page does, because only ECPay can tell whether
    it accepts the parameters and the CheckMacValue; on rejection it answers 200 too,
    with a page titled 交易失敗.
    """
    monkeypatch.setattr(
        "main.billing.services.ecpay.get_ecpay_config", lambda: STAGE_ECPAY_CONFIG
    )
    form = create_subscription_checkout(user=user, interval="month")

    response = requests.post(form["action_url"], data=form["params"], timeout=30)

    assert response.status_code == 200
    assert "<title>選擇支付方式|綠界科技</title>" in response.text
    assert f"<dd>{form['params']['MerchantTradeNo']}</dd>" in response.text
    assert 'id="TradeTotalAMT" class="obs-price">NT$65</dd>' in response.text
    assert 'id="liCredit"' in response.text

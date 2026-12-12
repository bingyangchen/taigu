import pytest

from main.billing.tests.ecpay_stage import STAGE_ECPAY_CONFIG
from main.billing.tests.unit.fake_ecpay import FakeEcpay


@pytest.fixture
def ecpay(monkeypatch: pytest.MonkeyPatch) -> FakeEcpay:
    fake = FakeEcpay()
    monkeypatch.setattr("main.billing.services.ecpay.requests.post", fake.post)
    monkeypatch.setattr(
        "main.billing.services.ecpay.get_ecpay_config", lambda: STAGE_ECPAY_CONFIG
    )
    return fake

import contextlib
import json
from collections.abc import Callable
from json import JSONDecodeError
from typing import Any

import pytest
from django.http import HttpRequest
from django.test import RequestFactory

from main.account.models import User
from main.billing.models import BillingProfile, Plan, SubscriptionStatus
from main.market.models import Security
from main.trade_plan.models import TradePlan
from main.trade_plan.views import (
    _delete_trade_plan,
    _update_trade_plan,
    create_trade_plan,
    list_trade_plans,
    update_or_delete_trade_plan,
)

type _MakeRequest = Callable[[dict[str, Any] | str], HttpRequest]


@pytest.mark.django_db
class TestTradePlanViews:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create(
            oauth_org="google",
            oauth_id="test_user",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def security(self) -> Security:
        return Security.objects.create(
            id="2330", name="台積電", market="tse", business="Semiconductor"
        )

    @pytest.fixture
    def make_request(self, user: User) -> _MakeRequest:
        """A dict body goes as JSON, a str as is."""

        def make(body: dict[str, Any] | str) -> HttpRequest:
            request = RequestFactory().post(
                "/", data=body, content_type="application/json"
            )
            request.user = user  # type: ignore
            return request

        return make

    @pytest.fixture
    def valid_trade_plan_data(self, security: Security) -> dict[str, Any]:
        return {
            "sid": security.pk,
            "plan_type": "buy",
            "target_price": 500.0,
            "target_quantity": 1000,
        }

    @pytest.mark.scenario("PLAN-R5.1")
    def test_create_trade_plan_success(
        self, make_request: _MakeRequest, valid_trade_plan_data: dict[str, Any]
    ) -> None:
        request = make_request(valid_trade_plan_data)

        response = create_trade_plan(request)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["sid"] == valid_trade_plan_data["sid"]
        assert data["plan_type"] == valid_trade_plan_data["plan_type"]
        assert TradePlan.objects.get(id=data["id"]).owner == request.user

    @pytest.mark.scenario("PLAN-R8.1")
    def test_create_trade_plan_rejects_missing_data(
        self, make_request: _MakeRequest
    ) -> None:
        request = make_request({"sid": "2330"})

        response = create_trade_plan(request)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("PLAN-R8.2")
    def test_create_trade_plan_rejects_negative_quantity(
        self, make_request: _MakeRequest, valid_trade_plan_data: dict[str, Any]
    ) -> None:
        valid_trade_plan_data["target_quantity"] = -1
        request = make_request(valid_trade_plan_data)

        response = create_trade_plan(request)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == (
            "Target quantity must be positive"
        )

    def test_create_trade_plan_invalid_json(self, make_request: _MakeRequest) -> None:
        request = make_request("invalid json")

        with pytest.raises(JSONDecodeError):
            create_trade_plan(request)

    def test_list_trade_plans_success(self, user: User, security: Security) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            security=security,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )
        request = RequestFactory().get("/")
        request.user = user  # type: ignore

        response = list_trade_plans(request)
        data = json.loads(response.getvalue())

        assert response.status_code == 200
        assert data["data"] == [
            {
                "id": plan.id,
                "sid": "2330",
                "company_name": "台積電",
                "plan_type": "buy",
                "target_price": 500.0,
                "target_quantity": 1000,
            }
        ]

    @pytest.mark.scenario("PLAN-R9.1", "PLAN-R9.2")
    def test_update_trade_plan_success(
        self, user: User, security: Security, make_request: _MakeRequest
    ) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            security=security,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )
        request = make_request(
            {
                "sid": security.pk,
                "plan_type": "sell",
                "target_price": 600.0,
                "target_quantity": 2000,
            }
        )

        response = _update_trade_plan(request, plan.id)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["plan_type"] == "sell"
        assert data["target_price"] == 600.0

    @pytest.mark.scenario("PLAN-R12.2")
    def test_delete_trade_plan_success(self, user: User, security: Security) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            security=security,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )

        request = RequestFactory().delete("/")
        request.user = user  # type: ignore

        response = _delete_trade_plan(request, plan.id)

        assert response.status_code == 200
        assert not TradePlan.objects.filter(id=plan.id).exists()

    @pytest.mark.scenario("PLAN-R12.2")
    def test_update_or_delete_trade_plan_delete_method(
        self, user: User, security: Security
    ) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            security=security,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )
        request = RequestFactory().delete("/")
        request.user = user  # type: ignore

        response = update_or_delete_trade_plan(request, plan.id)

        assert response.status_code == 200
        assert not TradePlan.objects.filter(id=plan.id).exists()

    def _make_plan_of_other_user(self, security: Security) -> TradePlan:
        other_user = User.objects.create(
            oauth_org="google",
            oauth_id="other_user",
            email="other@example.com",
            username="otheruser",
        )
        return TradePlan.objects.create(
            owner=other_user,
            security=security,
            plan_type="buy",
            target_price=123.45,
            target_quantity=7000,
        )

    @pytest.mark.scenario("PLAN-R1.1")
    def test_list_leaves_out_other_users_plans(
        self, user: User, security: Security
    ) -> None:
        self._make_plan_of_other_user(security)
        request = RequestFactory().get("/")
        request.user = user  # type: ignore

        response = list_trade_plans(request)

        assert response.status_code == 200
        assert json.loads(response.getvalue())["data"] == []

    @pytest.mark.scenario("PLAN-R1.2")
    def test_update_leaves_other_users_plan_unchanged(
        self, security: Security, make_request: _MakeRequest
    ) -> None:
        plan = self._make_plan_of_other_user(security)
        request = make_request(
            {
                "sid": security.pk,
                "plan_type": "sell",
                "target_price": 1,
                "target_quantity": 1,
            }
        )

        # The view lets TradePlan.DoesNotExist escape, which Django answers with a 500.
        # The scenario is about the plan, so the test does not depend on that answer.
        with contextlib.suppress(TradePlan.DoesNotExist):
            update_or_delete_trade_plan(request, plan.pk)

        plan.refresh_from_db()
        assert plan.plan_type == "buy"
        assert plan.target_price == 123.45
        assert plan.target_quantity == 7000

    @pytest.mark.scenario("PLAN-R5.3", "PLAN-R5.4")
    def test_create_trade_plan_rejects_plan_beyond_free_monthly_quota(
        self,
        user: User,
        security: Security,
        make_request: _MakeRequest,
        valid_trade_plan_data: dict[str, Any],
    ) -> None:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        for index in range(10):
            TradePlan.objects.create(
                owner=user,
                security=security,
                plan_type="buy",
                target_price=100 + index,
                target_quantity=1000,
            )
        request = make_request(valid_trade_plan_data)

        response = create_trade_plan(request)

        assert response.status_code == 402
        assert json.loads(response.content)["code"] == "QUOTA_EXCEEDED"
        assert json.loads(response.content)["resource"] == "trade_plans"
        assert TradePlan.objects.filter(owner=user).count() == 10

    @pytest.mark.scenario("PLAN-R8.3")
    def test_create_trade_plan_rejects_unknown_stock(
        self, make_request: _MakeRequest, valid_trade_plan_data: dict[str, Any]
    ) -> None:
        valid_trade_plan_data.update(sid="0000", target_price=100)
        request = make_request(valid_trade_plan_data)

        response = create_trade_plan(request)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == "Unknown Stock ID"
        assert not TradePlan.objects.exists()

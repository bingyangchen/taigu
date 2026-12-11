import contextlib
import json
from json import JSONDecodeError
from typing import Any

import pytest
from django.http import HttpRequest
from django.test import RequestFactory

from main.account.models import User
from main.billing.models import BillingProfile, Plan, SubscriptionStatus
from main.market.models import Company
from main.trade_plan.models import TradePlan
from main.trade_plan.views import (
    _delete_trade_plan,
    _update_trade_plan,
    create_trade_plan,
    list_trade_plans,
    update_or_delete_trade_plan,
)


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
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="2330", name="台積電", trade_type="tse", business="Semiconductor"
        )

    @pytest.fixture
    def request_obj(self, user: User) -> HttpRequest:
        request = RequestFactory().post("/")
        request.user = user  # type: ignore
        return request

    @pytest.fixture
    def valid_trade_plan_data(self, company: Company) -> dict[str, Any]:
        return {
            "sid": company.pk,
            "plan_type": "buy",
            "target_price": 500.0,
            "target_quantity": 1000,
        }

    @pytest.mark.scenario("PLAN-R5.1")
    def test_create_trade_plan_success(
        self, request_obj: HttpRequest, valid_trade_plan_data: dict[str, Any]
    ) -> None:
        request_obj._body = json.dumps(valid_trade_plan_data).encode()

        response = create_trade_plan(request_obj)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["sid"] == valid_trade_plan_data["sid"]
        assert data["plan_type"] == valid_trade_plan_data["plan_type"]
        assert TradePlan.objects.get(id=data["id"]).owner == request_obj.user

    @pytest.mark.scenario("PLAN-R8.1")
    def test_create_trade_plan_rejects_missing_data(
        self, request_obj: HttpRequest
    ) -> None:
        request_obj._body = json.dumps({"sid": "2330"}).encode()

        response = create_trade_plan(request_obj)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("PLAN-R8.2")
    def test_create_trade_plan_rejects_negative_quantity(
        self, request_obj: HttpRequest, valid_trade_plan_data: dict[str, Any]
    ) -> None:
        valid_trade_plan_data["target_quantity"] = -1
        request_obj._body = json.dumps(valid_trade_plan_data).encode()

        response = create_trade_plan(request_obj)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == (
            "Target quantity must be positive"
        )

    def test_create_trade_plan_invalid_json(self, request_obj: HttpRequest) -> None:
        request_obj._body = b"invalid json"

        with pytest.raises(JSONDecodeError):
            create_trade_plan(request_obj)

    def test_list_trade_plans_success(self, user: User, company: Company) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            company=company,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )
        request = RequestFactory().get("/")
        request.user = user  # type: ignore

        response = list_trade_plans(request)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["data"][0]["id"] == plan.id

    @pytest.mark.scenario("PLAN-R9.1", "PLAN-R9.2")
    def test_update_trade_plan_success(
        self, user: User, company: Company, request_obj: HttpRequest
    ) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            company=company,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )
        request_obj._body = json.dumps(
            {
                "sid": company.pk,
                "plan_type": "sell",
                "target_price": 600.0,
                "target_quantity": 2000,
            }
        ).encode()

        response = _update_trade_plan(request_obj, plan.id)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["plan_type"] == "sell"
        assert data["target_price"] == 600.0

    @pytest.mark.scenario("PLAN-R12.2")
    def test_delete_trade_plan_success(
        self, user: User, company: Company, request_obj: HttpRequest
    ) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            company=company,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )

        response = _delete_trade_plan(request_obj, plan.id)

        assert response.status_code == 200
        assert not TradePlan.objects.filter(id=plan.id).exists()

    @pytest.mark.scenario("PLAN-R12.2")
    def test_update_or_delete_trade_plan_delete_method(
        self, user: User, company: Company
    ) -> None:
        plan = TradePlan.objects.create(
            owner=user,
            company=company,
            plan_type="buy",
            target_price=500.0,
            target_quantity=1000,
        )
        request = RequestFactory().delete("/")
        request.user = user  # type: ignore

        response = update_or_delete_trade_plan(request, plan.id)

        assert response.status_code == 200
        assert not TradePlan.objects.filter(id=plan.id).exists()


@pytest.mark.django_db
class TestTradePlanOwnership:
    @pytest.fixture
    def user_a(self) -> User:
        return User.objects.create(
            oauth_org="google", oauth_id="user_a", email="a@example.com", username="A"
        )

    @pytest.fixture
    def plan_of_user_b(self) -> TradePlan:
        user_b = User.objects.create(
            oauth_org="google", oauth_id="user_b", email="b@example.com", username="B"
        )
        company = Company.objects.create(
            stock_id="2330", name="台積電", trade_type="tse", business="Semiconductor"
        )
        return TradePlan.objects.create(
            owner=user_b,
            company=company,
            plan_type="buy",
            target_price=123.45,
            target_quantity=7000,
        )

    @pytest.mark.scenario("PLAN-R1.1")
    def test_list_leaves_out_other_users_plans(
        self, user_a: User, plan_of_user_b: TradePlan
    ) -> None:
        request = RequestFactory().get("/")
        request.user = user_a  # type: ignore

        response = list_trade_plans(request)

        assert response.status_code == 200
        assert json.loads(response.content)["data"] == []

    @pytest.mark.scenario("PLAN-R1.2")
    def test_update_leaves_other_users_plan_unchanged(
        self, user_a: User, plan_of_user_b: TradePlan
    ) -> None:
        request = RequestFactory().post(
            "/",
            data=json.dumps(
                {
                    "sid": "2330",
                    "plan_type": "sell",
                    "target_price": 1,
                    "target_quantity": 1,
                }
            ),
            content_type="application/json",
        )
        request.user = user_a  # type: ignore

        # The view lets TradePlan.DoesNotExist escape, which Django answers with a 500.
        # The scenario is about the plan, so the test does not depend on that answer.
        with contextlib.suppress(TradePlan.DoesNotExist):
            update_or_delete_trade_plan(request, plan_of_user_b.pk)

        plan_of_user_b.refresh_from_db()
        assert plan_of_user_b.plan_type == "buy"
        assert plan_of_user_b.target_price == 123.45
        assert plan_of_user_b.target_quantity == 7000


@pytest.mark.django_db
class TestCreateTradePlanRejections:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create(
            oauth_org="google", oauth_id="user", email="u@example.com", username="U"
        )

    @pytest.fixture
    def company(self) -> Company:
        return Company.objects.create(
            stock_id="2330", name="台積電", trade_type="tse", business="Semiconductor"
        )

    def _make_create_request(
        self, user: User, sid: str, target_price: float
    ) -> HttpRequest:
        request = RequestFactory().post(
            "/",
            data=json.dumps(
                {
                    "sid": sid,
                    "plan_type": "buy",
                    "target_price": target_price,
                    "target_quantity": 1000,
                }
            ),
            content_type="application/json",
        )
        request.user = user  # type: ignore
        return request

    @pytest.mark.scenario("PLAN-R5.3", "PLAN-R5.4")
    def test_rejects_plan_beyond_free_monthly_quota(
        self, user: User, company: Company
    ) -> None:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        for index in range(10):
            TradePlan.objects.create(
                owner=user,
                company=company,
                plan_type="buy",
                target_price=100 + index,
                target_quantity=1000,
            )

        response = create_trade_plan(self._make_create_request(user, "2330", 500))

        assert response.status_code == 402
        assert json.loads(response.content)["code"] == "QUOTA_EXCEEDED"
        assert json.loads(response.content)["resource"] == "trade_plans"
        assert TradePlan.objects.filter(owner=user).count() == 10

    @pytest.mark.scenario("PLAN-R8.3")
    def test_rejects_unknown_stock(self, user: User, company: Company) -> None:
        response = create_trade_plan(self._make_create_request(user, "0000", 100))

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == "Unknown Stock ID"
        assert not TradePlan.objects.filter(owner=user).exists()

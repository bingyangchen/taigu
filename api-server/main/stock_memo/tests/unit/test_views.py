import json
from json import JSONDecodeError

import pytest
from django.http import HttpRequest
from django.test import RequestFactory

from main.account.models import User
from main.market.models import MaterialFact, Security
from main.stock_memo.models import StockMemo
from main.stock_memo.views import list_company_info, update_or_create_stock_memo


@pytest.mark.django_db
class TestStockMemoViews:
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
    def request_obj(self, user: User) -> HttpRequest:
        request = RequestFactory().post("/")
        request.user = user  # type: ignore
        return request

    @pytest.mark.scenario("STOCK-R14.1")
    def test_update_or_create_stock_memo_create_new(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        request_obj._body = json.dumps({"note": "New test memo"}).encode()

        response = update_or_create_stock_memo(request_obj, security.pk)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data["sid"] == security.pk
        assert data["note"] == "New test memo"
        assert StockMemo.objects.get(
            owner=request_obj.user, security=security
        ).note == ("New test memo")

    def test_update_or_create_stock_memo_unknown_security(
        self, request_obj: HttpRequest
    ) -> None:
        request_obj._body = json.dumps({"note": "Test memo"}).encode()

        response = update_or_create_stock_memo(request_obj, "unknown_sid")

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == "Unknown Stock ID"

    def test_update_or_create_stock_memo_invalid_json(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        request_obj._body = b"invalid json"

        with pytest.raises(JSONDecodeError):
            update_or_create_stock_memo(request_obj, security.pk)

    def test_list_company_info_includes_stock_memo_and_material_facts(
        self, user: User, security: Security
    ) -> None:
        StockMemo.objects.create(owner=user, security=security, note="TSMC memo")
        MaterialFact.objects.create(
            security=security,
            date_time="2024-01-01T10:00:00Z",
            title="Material fact",
            description="Description",
        )
        request = RequestFactory().get("/", {"sids": security.pk})
        request.user = user  # type: ignore

        response = list_company_info(request)
        data = json.loads(response.content)

        assert response.status_code == 200
        assert data[security.pk]["note"] == "TSMC memo"
        assert data[security.pk]["material_facts"][0]["title"] == "Material fact"

    def test_list_company_info_requires_sids(self, user: User) -> None:
        request = RequestFactory().get("/")
        request.user = user  # type: ignore

        response = list_company_info(request)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == "sids is required."

    def test_list_company_info_unknown_company_returns_empty_map(
        self, user: User
    ) -> None:
        request = RequestFactory().get("/", {"sids": "unknown"})
        request.user = user  # type: ignore

        response = list_company_info(request)

        assert response.status_code == 200
        assert json.loads(response.content) == {}

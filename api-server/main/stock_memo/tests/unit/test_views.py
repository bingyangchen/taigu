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

    @pytest.mark.parametrize(
        ("note", "saved_note"),
        [
            pytest.param(
                "  等法說會  ",
                "等法說會",
                id="surrounding spaces",
                marks=pytest.mark.scenario("STOCK-R14.9"),
            ),
            pytest.param(
                f"\n{'測' * 4096}\n",
                "測" * 4096,
                id="longest",
                marks=pytest.mark.scenario("STOCK-R14.7"),
            ),
            pytest.param("😀" * 4096, "😀" * 4096, id="longest in emoji"),
            pytest.param(None, "", id="null"),
        ],
    )
    def test_update_or_create_stock_memo_strips_the_note(
        self,
        request_obj: HttpRequest,
        security: Security,
        note: str | None,
        saved_note: str,
    ) -> None:
        request_obj._body = json.dumps({"note": note}).encode()

        response = update_or_create_stock_memo(request_obj, security.pk)

        assert response.status_code == 200
        assert json.loads(response.content)["note"] == saved_note
        assert StockMemo.objects.get().note == saved_note

    @pytest.mark.scenario("STOCK-R14.8")
    def test_update_or_create_stock_memo_rejects_a_note_over_4096_characters(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        StockMemo.objects.create(
            owner=request_obj.user, security=security, note="等法說會"
        )
        request_obj._body = json.dumps({"note": "測" * 4097}).encode()

        response = update_or_create_stock_memo(request_obj, security.pk)

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "筆記不能超過 4,096 個字。"}
        assert StockMemo.objects.get().note == "等法說會"

    def test_update_or_create_stock_memo_rejects_a_note_that_is_not_text(
        self, request_obj: HttpRequest, security: Security
    ) -> None:
        request_obj._body = json.dumps({"note": 123}).encode()

        response = update_or_create_stock_memo(request_obj, security.pk)

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "筆記需為文字。"}
        assert not StockMemo.objects.exists()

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

    @pytest.mark.parametrize(("sid_count", "status_code"), [(10, 200), (11, 400)])
    def test_list_company_info_allows_10_stocks_at_once(
        self, user: User, sid_count: int, status_code: int
    ) -> None:
        sids = ",".join(str(2330 + index) for index in range(sid_count))
        request = RequestFactory().get("/", {"sids": sids})
        request.user = user  # type: ignore

        assert list_company_info(request).status_code == status_code

    def test_list_company_info_unknown_company_returns_empty_map(
        self, user: User
    ) -> None:
        request = RequestFactory().get("/", {"sids": "unknown"})
        request.user = user  # type: ignore

        response = list_company_info(request)

        assert response.status_code == 200
        assert json.loads(response.content) == {}

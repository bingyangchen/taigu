import json
from datetime import date, timedelta
from json.decoder import JSONDecodeError

import pytest
from django.core.exceptions import ObjectDoesNotExist
from django.http import HttpResponseNotAllowed, JsonResponse
from django.test import Client, RequestFactory
from django.utils import timezone

from main.account import ACCESS_COOKIE_NAME, OAuthOrganization
from main.account.models import User
from main.account.services.tokens import issue_token_pair
from main.billing.models import BillingProfile, Plan, SubscriptionStatus
from main.billing.services.entitlements import (
    FREE_QUOTA,
    QuotaExceededError,
    assert_can_create_trade_record,
)
from main.handling_fee.models import HandlingFeeDiscountRecord
from main.handling_fee.views import (
    _create_discount,
    _delete_discount,
    _list_discounts,
    _update_discount,
    create_or_list_discount,
    update_or_delete_discount,
)
from main.market.models import Security
from main.trade_record.models import TradeRecord


@pytest.mark.django_db
class TestCreateOrListDiscountView:
    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.mark.scenario("FEE-R7.1")
    def test_create_or_list_discount_post_method(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "2023-12-01", "amount": 100, "memo": "Test memo"}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create_or_list_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "id" in data
        assert data["date"] == "2023-12-01"
        assert data["amount"] == 100
        assert data["memo"] == "Test memo"

    def test_create_or_list_discount_get_method(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        HandlingFeeDiscountRecord.objects.create(
            owner=user, date=date(2023, 12, 1), amount=100, memo="First"
        )
        HandlingFeeDiscountRecord.objects.create(
            owner=user, date=date(2023, 12, 2), amount=200, memo="Second"
        )

        request = request_factory.get("/api/handling-fee/discount/")
        request.user = user

        response = create_or_list_discount(request)

        assert response.status_code == 200

        data = json.loads(response.getvalue())
        assert "data" in data
        assert len(data["data"]) == 2

    def test_create_or_list_discount_invalid_method(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.put("/api/handling-fee/discount/")
        request.user = user

        response = create_or_list_discount(request)

        assert isinstance(response, HttpResponseNotAllowed)
        assert response.status_code == 405


@pytest.mark.django_db
class TestCreateDiscountView:
    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.mark.scenario("FEE-R7.1")
    def test_create_discount_valid(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "2023-12-01", "amount": 100, "memo": "Test memo"}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert "id" in data
        assert data["date"] == "2023-12-01"
        assert data["amount"] == 100
        assert data["memo"] == "Test memo"

        assert HandlingFeeDiscountRecord.objects.filter(
            owner=user, date=date(2023, 12, 1), amount=100
        ).exists()

    @pytest.mark.scenario("FEE-R7.2")
    def test_create_discount_without_memo(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "2023-12-01", "amount": 100}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["memo"] == ""

    @pytest.mark.scenario("FEE-R8.8")
    @pytest.mark.parametrize(
        ("memo", "saved_memo"),
        [
            pytest.param("  9 月退佣  ", "9 月退佣", id="surrounding spaces"),
            pytest.param("   ", "", id="spaces only"),
            pytest.param(None, "", id="null"),
            pytest.param(
                f" {'測' * 100} ",
                "測" * 100,
                id="longest",
                marks=pytest.mark.scenario("FEE-R8.6"),
            ),
            pytest.param("😀" * 100, "😀" * 100, id="longest in emoji"),
        ],
    )
    def test_create_discount_strips_the_memo(
        self,
        request_factory: RequestFactory,
        user: User,
        memo: str | None,
        saved_memo: str,
    ) -> None:
        request = request_factory.post(
            "/api/handling-fee/discount/",
            data={"date": "2026-10-21", "amount": 200, "memo": memo},
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert response.status_code == 200
        assert json.loads(response.content)["memo"] == saved_memo
        assert HandlingFeeDiscountRecord.objects.get().memo == saved_memo

    @pytest.mark.scenario("FEE-R8.7")
    def test_create_discount_rejects_a_memo_over_100_characters(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.post(
            "/api/handling-fee/discount/",
            data={"date": "2026-10-21", "amount": 200, "memo": "測" * 101},
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "備註不能超過 100 個字。"}
        assert not HandlingFeeDiscountRecord.objects.exists()

    def test_create_discount_rejects_a_memo_that_is_not_text(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.post(
            "/api/handling-fee/discount/",
            data={"date": "2026-10-21", "amount": 200, "memo": 123},
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "備註需為文字。"}
        assert not HandlingFeeDiscountRecord.objects.exists()

    @pytest.mark.scenario("FEE-R13.1")
    def test_create_discount_after_free_quota_runs_out(self, user: User) -> None:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        security = Security.objects.create(id="2330", name="台積電")
        record_quota = FREE_QUOTA.monthly_records
        assert record_quota is not None
        TradeRecord.objects.bulk_create(
            TradeRecord(
                owner=user,
                security=security,
                deal_time=timezone.localdate(),
                deal_price=100,
                deal_quantity=1,
                handling_fee=1,
            )
            for _ in range(record_quota)
        )
        with pytest.raises(QuotaExceededError):
            assert_can_create_trade_record(user)
        browser = Client()
        browser.cookies[ACCESS_COOKIE_NAME] = issue_token_pair(user).access_token

        response = browser.post(
            "/api/handling-fee/discount",
            data={"date": "2026-10-21", "amount": 200},
            content_type="application/json",
        )

        assert response.status_code == 200
        assert HandlingFeeDiscountRecord.objects.filter(owner=user, amount=200).exists()

    @pytest.mark.scenario("FEE-R15.1")
    def test_create_discount_missing_date(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"amount": 100}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("FEE-R15.1")
    def test_create_discount_missing_amount(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "2023-12-01"}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("FEE-R14.3")
    def test_create_discount_negative_amount(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "2023-12-01", "amount": -100}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Amount must be positive"

    @pytest.mark.scenario("FEE-R14.2")
    def test_create_discount_zero_amount(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "2023-12-01", "amount": 0}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["amount"] == 0

    @pytest.mark.scenario("FEE-R15.2")
    def test_create_discount_invalid_date_format(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "invalid-date", "amount": 100}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Invalid Date Format"

    @pytest.mark.scenario("FEE-R15.2")
    def test_create_discount_wrong_date_format(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"date": "12/01/2023", "amount": 100}

        request = request_factory.post(
            "/api/handling-fee/discount/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _create_discount(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Invalid Date Format"

    def test_create_discount_invalid_json(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.post(
            "/api/handling-fee/discount/",
            data="invalid json",
            content_type="application/json",
        )
        request.user = user

        with pytest.raises(JSONDecodeError):
            _create_discount(request)


@pytest.mark.django_db
class TestListDiscountsView:
    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def other_user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="other_oauth_id",
            email="other@example.com",
            username="otheruser",
        )

    @pytest.mark.scenario("FEE-R6.1")
    def test_list_discounts_with_records(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        added_at = timezone.now()
        for minutes, (memo, day) in enumerate((("B", 15), ("A", 1), ("C", 15))):
            record = HandlingFeeDiscountRecord.objects.create(
                owner=user, date=date(2026, 9, day), amount=10, memo=memo
            )

            # Records added in one moment can share a timestamp, which would leave
            # their order to the database.
            HandlingFeeDiscountRecord.objects.filter(pk=record.pk).update(
                created_at=added_at + timedelta(minutes=minutes)
            )

        request = request_factory.get("/api/handling-fee/discount/")
        request.user = user

        response = _list_discounts(request)

        assert response.status_code == 200

        data = json.loads(response.getvalue())
        assert [record["memo"] for record in data["data"]] == ["C", "B", "A"]
        assert set(data["data"][0].keys()) == {"id", "date", "amount", "memo"}

    def test_list_discounts_empty(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.get("/api/handling-fee/discount/")
        request.user = user

        response = _list_discounts(request)

        assert response.status_code == 200

        data = json.loads(response.getvalue())
        assert "data" in data
        assert len(data["data"]) == 0

    @pytest.mark.scenario("FEE-R16.1")
    def test_list_discounts_only_owner_records(
        self, request_factory: RequestFactory, user: User, other_user: User
    ) -> None:
        HandlingFeeDiscountRecord.objects.create(
            owner=user, date=date(2023, 12, 1), amount=100, memo="User's discount"
        )
        HandlingFeeDiscountRecord.objects.create(
            owner=other_user,
            date=date(2023, 12, 2),
            amount=200,
            memo="Other user's discount",
        )

        request = request_factory.get("/api/handling-fee/discount/")
        request.user = user

        response = _list_discounts(request)

        assert response.status_code == 200

        data = json.loads(response.getvalue())
        assert "data" in data
        assert len(data["data"]) == 1
        assert data["data"][0]["memo"] == "User's discount"


@pytest.mark.django_db
class TestUpdateOrDeleteDiscountView:
    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def discount(self, user: User) -> HandlingFeeDiscountRecord:
        return HandlingFeeDiscountRecord.objects.create(
            owner=user, date=date(2023, 12, 1), amount=100, memo="Original memo"
        )

    def test_update_or_delete_discount_put_method(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"date": "2023-12-02", "amount": 200, "memo": "Updated memo"}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["date"] == "2023-12-02"
        assert data["amount"] == 200
        assert data["memo"] == "Updated memo"

    @pytest.mark.scenario("FEE-R10.1")
    def test_update_or_delete_discount_delete_method(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        record_id = discount.pk

        request = request_factory.delete(f"/api/handling-fee/discount/{record_id}/")
        request.user = user

        response = update_or_delete_discount(request, str(record_id))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data == {}

        assert not HandlingFeeDiscountRecord.objects.filter(pk=record_id).exists()

    def test_update_or_delete_discount_invalid_method(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        request = request_factory.get(f"/api/handling-fee/discount/{discount.pk}/")
        request.user = user

        response = update_or_delete_discount(request, str(discount.pk))

        assert isinstance(response, HttpResponseNotAllowed)
        assert response.status_code == 405


@pytest.mark.django_db
class TestUpdateDiscountView:
    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def discount(self, user: User) -> HandlingFeeDiscountRecord:
        return HandlingFeeDiscountRecord.objects.create(
            owner=user, date=date(2023, 12, 1), amount=100, memo="Original memo"
        )

    @pytest.mark.scenario("FEE-R9.1")
    def test_update_discount_all_fields(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"date": "2023-12-02", "amount": 200, "memo": "Updated memo"}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["date"] == "2023-12-02"
        assert data["amount"] == 200
        assert data["memo"] == "Updated memo"

        discount.refresh_from_db()
        assert discount.date == date(2023, 12, 2)
        assert discount.amount == 200
        assert discount.memo == "Updated memo"

    def test_update_discount_partial_update_date(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"date": "2023-12-05"}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["date"] == "2023-12-05"
        assert data["amount"] == 100
        assert data["memo"] == "Original memo"

    def test_update_discount_partial_update_amount(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"amount": 250}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["date"] == "2023-12-01"
        assert data["amount"] == 250
        assert data["memo"] == "Original memo"

    def test_update_discount_partial_update_memo(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"memo": "New memo text"}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["date"] == "2023-12-01"
        assert data["amount"] == 100
        assert data["memo"] == "New memo text"

    @pytest.mark.scenario("FEE-R9.2")
    def test_update_discount_clears_memo(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        """An empty memo is a value to store, not a field left out."""
        payload = {"date": "2023-12-01", "amount": 100, "memo": ""}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200
        discount.refresh_from_db()
        assert discount.memo == ""

    def test_update_discount_strips_the_memo(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data={"memo": "  9 月退佣  "},
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert response.status_code == 200
        assert json.loads(response.content)["memo"] == "9 月退佣"
        discount.refresh_from_db()
        assert discount.memo == "9 月退佣"

    @pytest.mark.scenario("FEE-R8.7")
    def test_update_discount_rejects_a_memo_over_100_characters(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data={"amount": 300, "memo": "測" * 101},
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "備註不能超過 100 個字。"}
        discount.refresh_from_db()
        assert (discount.amount, discount.memo) == (100, "Original memo")

    def test_update_discount_rejects_a_memo_that_is_not_text(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data={"amount": 300, "memo": 123},
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert response.status_code == 400
        assert json.loads(response.content) == {"message": "備註需為文字。"}
        discount.refresh_from_db()
        assert (discount.amount, discount.memo) == (100, "Original memo")

    def test_update_discount_empty_payload(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["date"] == "2023-12-01"
        assert data["amount"] == 100
        assert data["memo"] == "Original memo"

    @pytest.mark.scenario("FEE-R14.3")
    def test_update_discount_negative_amount(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"amount": -50}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Amount must be positive"

    @pytest.mark.scenario("FEE-R15.2")
    def test_update_discount_invalid_date_format(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        payload = {"date": "invalid-date"}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = _update_discount(request, str(discount.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Invalid Date Format"

    def test_update_discount_nonexistent_record(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {"amount": 200}

        request = request_factory.put(
            "/api/handling-fee/discount/99999/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        with pytest.raises(ObjectDoesNotExist):
            _update_discount(request, "99999")

    @pytest.mark.scenario("FEE-R16.1")
    def test_update_discount_other_users_record(
        self, request_factory: RequestFactory, discount: HandlingFeeDiscountRecord
    ) -> None:
        other_user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="other_oauth_id",
            email="other@example.com",
            username="otheruser",
        )

        payload = {"amount": 200}

        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = other_user

        with pytest.raises(ObjectDoesNotExist):
            _update_discount(request, str(discount.pk))

    def test_update_discount_invalid_json(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        request = request_factory.put(
            f"/api/handling-fee/discount/{discount.pk}/",
            data="invalid json",
            content_type="application/json",
        )
        request.user = user

        with pytest.raises(JSONDecodeError):
            _update_discount(request, str(discount.pk))


@pytest.mark.django_db
class TestDeleteDiscountView:
    @pytest.fixture
    def request_factory(self) -> RequestFactory:
        return RequestFactory()

    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="testuser",
        )

    @pytest.fixture
    def discount(self, user: User) -> HandlingFeeDiscountRecord:
        return HandlingFeeDiscountRecord.objects.create(
            owner=user, date=date(2023, 12, 1), amount=100, memo="Test memo"
        )

    @pytest.mark.scenario("FEE-R10.1")
    def test_delete_discount_success(
        self,
        request_factory: RequestFactory,
        user: User,
        discount: HandlingFeeDiscountRecord,
    ) -> None:
        record_id = discount.pk

        request = request_factory.delete(f"/api/handling-fee/discount/{record_id}/")
        request.user = user

        response = _delete_discount(request, str(record_id))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data == {}

        assert not HandlingFeeDiscountRecord.objects.filter(pk=record_id).exists()

    def test_delete_discount_nonexistent_record(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.delete("/api/handling-fee/discount/99999/")
        request.user = user

        with pytest.raises(ObjectDoesNotExist):
            _delete_discount(request, "99999")

    @pytest.mark.scenario("FEE-R16.1")
    def test_delete_discount_other_users_record(
        self, request_factory: RequestFactory, discount: HandlingFeeDiscountRecord
    ) -> None:
        other_user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="other_oauth_id",
            email="other@example.com",
            username="otheruser",
        )

        request = request_factory.delete(f"/api/handling-fee/discount/{discount.pk}/")
        request.user = other_user

        with pytest.raises(ObjectDoesNotExist):
            _delete_discount(request, str(discount.pk))

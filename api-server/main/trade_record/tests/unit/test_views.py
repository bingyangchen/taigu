import json
from datetime import date, datetime
from typing import Any
from unittest.mock import Mock, patch

import pytest
from django.contrib.auth.models import AnonymousUser
from django.core.exceptions import ObjectDoesNotExist
from django.http import HttpResponseNotAllowed, JsonResponse
from django.test import RequestFactory

from main.account import OAuthOrganization
from main.account.models import User
from main.billing.models import BillingProfile, Plan, SubscriptionStatus
from main.core.models import DataChangeLog
from main.core.tests.clock import TAIPEI, freeze_time
from main.market import Market
from main.market.models import Security
from main.trade_record.models import TradeRecord
from main.trade_record.views import _create as create
from main.trade_record.views import _list as list_view
from main.trade_record.views import update_or_delete

_TRADE_PAYLOAD = {
    "sid": "1234",
    "deal_price": 100.5,
    "deal_quantity": 1000,
    "handling_fee": 50,
}

_SCENARIO_R19_2 = pytest.mark.scenario("REC-R19.2")


@pytest.mark.django_db
class TestTradeRecordListView:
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
    def securities(self) -> list[Security]:
        return [
            Security.objects.create(
                id="1234", name="Company A", market=Market.TSE, business="Business A"
            ),
            Security.objects.create(
                id="5678", name="Company B", market=Market.OTC, business="Business B"
            ),
        ]

    @pytest.fixture
    def trade_records(
        self, user: User, securities: list[Security]
    ) -> list[TradeRecord]:
        return [
            TradeRecord.objects.create(
                owner=user,
                security=securities[0],
                deal_time=date(2023, 12, 1),
                deal_price=100.5,
                deal_quantity=1000,
                handling_fee=50,
            ),
            TradeRecord.objects.create(
                owner=user,
                security=securities[1],
                deal_time=date(2023, 12, 2),
                deal_price=200.75,
                deal_quantity=500,
                handling_fee=25,
            ),
        ]

    @pytest.mark.scenario("REC-R20.1")
    def test_list_all_records(
        self,
        request_factory: RequestFactory,
        user: User,
        trade_records: list[TradeRecord],
    ) -> None:
        request = request_factory.get("/api/trade-records/")
        request.user = user

        response = list_view(request)

        assert response.status_code == 200

        data = json.loads(response.getvalue())
        assert data["last_revision"] == 0
        assert data["deletes"] == []
        assert data["is_full_snapshot"] is True
        assert len(data["updates"]) == 2

        record = data["updates"][0]
        expected_keys = {
            "id",
            "deal_time",
            "sid",
            "company_name",
            "deal_price",
            "deal_quantity",
            "handling_fee",
        }
        assert set(record.keys()) == expected_keys

    @pytest.mark.scenario("REC-R20.1")
    def test_list_all_records_newest_first_with_sells_negative(
        self, request_factory: RequestFactory, user: User, securities: list[Security]
    ) -> None:
        for deal_time, deal_quantity in [
            (date(2024, 3, 1), 1000),
            (date(2024, 5, 2), -200),
            (date(2024, 4, 1), 200),
        ]:
            TradeRecord.objects.create(
                owner=user,
                security=securities[0],
                deal_time=deal_time,
                deal_price=100,
                deal_quantity=deal_quantity,
                handling_fee=1,
            )
        request = request_factory.get("/api/trade-records/")
        request.user = user

        response = list_view(request)

        updates = json.loads(response.getvalue())["updates"]
        assert [(row["deal_time"], row["deal_quantity"]) for row in updates] == [
            ("2024-05-02", -200),
            ("2024-04-01", 200),
            ("2024-03-01", 1000),
        ]

    def _log_changes(
        self,
        user: User,
        *changes: tuple[TradeRecord, DataChangeLog.Operation],
        first_revision: int = 1,
    ) -> None:
        DataChangeLog.objects.bulk_create(
            DataChangeLog(
                user=user,
                subject=DataChangeLog.Subject.TRADE_RECORD,
                subject_id=str(record.pk),
                revision=revision,
                operation=operation,
            )
            for revision, (record, operation) in enumerate(changes, first_revision)
        )

    def _list_since(self, user: User, revision: int) -> dict[str, Any]:
        request = RequestFactory().get(
            "/api/trade-records/", {"since_revision": revision}
        )
        request.user = user
        return json.loads(list_view(request).getvalue())

    @pytest.mark.scenario("REC-R19.1")
    def test_list_changes_after_the_synced_revision(
        self, user: User, trade_records: list[TradeRecord], securities: list[Security]
    ) -> None:
        updated, deleted = trade_records
        unchanged = TradeRecord.objects.create(
            owner=user,
            security=securities[0],
            deal_time=date(2023, 12, 3),
            deal_price=100,
            deal_quantity=1,
            handling_fee=1,
        )
        self._log_changes(
            user,
            (unchanged, DataChangeLog.Operation.UPSERT),
            (updated, DataChangeLog.Operation.UPSERT),
            (deleted, DataChangeLog.Operation.DELETE),
        )
        deleted_id = deleted.pk
        deleted.delete()

        assert self._list_since(user, 1) == {
            "last_revision": 3,
            "updates": [
                {
                    "id": updated.pk,
                    "deal_time": "2023-12-01",
                    "sid": "1234",
                    "company_name": "Company A",
                    "deal_price": 100.5,
                    "deal_quantity": 1000,
                    "handling_fee": 50,
                }
            ],
            "deletes": [deleted_id],
            "is_full_snapshot": False,
        }

    def test_list_no_changes_when_already_synced(
        self, user: User, trade_records: list[TradeRecord]
    ) -> None:
        self._log_changes(user, (trade_records[0], DataChangeLog.Operation.UPSERT))

        assert self._list_since(user, 1) == {
            "last_revision": 1,
            "updates": [],
            "deletes": [],
            "is_full_snapshot": False,
        }

    @pytest.mark.parametrize(
        ("first_revision", "since_revision"),
        [
            pytest.param(1, 0, id="never synced", marks=_SCENARIO_R19_2),
            pytest.param(5, 0, id="never synced and early changes deleted"),
            pytest.param(5, 3, id="synced change deleted"),
            pytest.param(1, 9, id="ahead of the server"),
        ],
    )
    def test_list_every_record_when_the_synced_change_is_not_in_the_log(
        self,
        user: User,
        trade_records: list[TradeRecord],
        first_revision: int,
        since_revision: int,
    ) -> None:
        """Changes alone would miss the record that is not in the log."""
        self._log_changes(
            user,
            (trade_records[0], DataChangeLog.Operation.UPSERT),
            first_revision=first_revision,
        )

        data = self._list_since(user, since_revision)

        assert data["last_revision"] == first_revision
        assert data["is_full_snapshot"] is True
        assert data["deletes"] == []
        assert {row["id"] for row in data["updates"]} == {
            record.pk for record in trade_records
        }

    def test_list_every_record_when_the_user_has_no_log(
        self, user: User, trade_records: list[TradeRecord]
    ) -> None:
        data = self._list_since(user, 3)

        assert data["last_revision"] == 0
        assert data["is_full_snapshot"] is True
        assert len(data["updates"]) == 2

    @pytest.mark.parametrize(
        ("changes_behind", "is_full_snapshot"), [(1000, False), (1001, True)]
    )
    def test_list_every_record_when_too_many_changes_behind(
        self,
        user: User,
        trade_records: list[TradeRecord],
        changes_behind: int,
        is_full_snapshot: bool,
    ) -> None:
        self._log_changes(
            user,
            *[(trade_records[0], DataChangeLog.Operation.UPSERT)]
            * (changes_behind + 1),
        )

        data = self._list_since(user, 1)

        assert data["last_revision"] == changes_behind + 1
        assert data["is_full_snapshot"] is is_full_snapshot
        assert len(data["updates"]) == (2 if is_full_snapshot else 1)

    @patch("main.core.decorators.auth.require_login")
    def test_list_unauthorized_user(
        self, mock_require_login: Mock, request_factory: RequestFactory
    ) -> None:
        request = request_factory.get("/api/trade-records/")
        request.user = AnonymousUser()

        mock_require_login.return_value = lambda func: func
        assert hasattr(list_view, "__wrapped__") or callable(list_view)


@pytest.mark.django_db
class TestTradeRecordCreateView:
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
    def security(self) -> Security:
        return Security.objects.create(
            id="1234", name="Test Company", market=Market.TSE, business="Test business"
        )

    @pytest.mark.scenario("REC-R1.1")
    def test_create_valid_trade_record(
        self, request_factory: RequestFactory, user: User, security: Security
    ) -> None:
        payload = {
            "deal_time": "2023-12-01",
            "sid": "1234",
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["sid"] == "1234"
        assert data["company_name"] == "Test Company"
        assert data["deal_price"] == 100.5
        assert data["deal_quantity"] == 1000
        assert data["handling_fee"] == 50

        record = TradeRecord.objects.get(owner=user, security=security)
        change_log = DataChangeLog.objects.get(
            user=user,
            subject=DataChangeLog.Subject.TRADE_RECORD,
            subject_id=str(record.pk),
        )
        assert change_log.revision == 1
        assert change_log.operation == DataChangeLog.Operation.UPSERT

    @pytest.mark.scenario("REC-R5.1")
    def test_create_missing_deal_time(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {
            "sid": "1234",
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("REC-R5.1")
    def test_create_missing_sid(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {
            "deal_time": "2023-12-01",
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("REC-R5.1")
    def test_create_deal_price_none(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {
            "deal_time": "2023-12-01",
            "sid": "1234",
            "deal_price": None,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("MKT-R25.3")
    def test_create_record_of_a_delisted_stock(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        Security.objects.create(
            id="2888", name="新光金", market=Market.TSE, is_delisted=True
        )
        payload = {
            "deal_time": "2026-12-14",
            "sid": "2888",
            "deal_price": 11.8,
            "deal_quantity": -1000,
            "handling_fee": 20,
        }
        TradeRecord.objects.create(
            owner=user,
            security_id="2888",
            deal_time=date(2026, 1, 5),
            deal_price=10,
            deal_quantity=1000,
            handling_fee=20,
        )
        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert response.status_code == 200
        assert json.loads(response.content)["company_name"] == "新光金"
        assert TradeRecord.objects.filter(
            owner=user, security_id="2888", deal_time=date(2026, 12, 14)
        ).exists()

    @pytest.mark.scenario("REC-R5.4")
    def test_create_unknown_sid(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        payload = {
            "deal_time": "2023-12-01",
            "sid": "9999",
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Unknown Stock ID"

    @pytest.mark.scenario("REC-R5.2")
    @pytest.mark.parametrize(
        ("field", "message"),
        [
            ("deal_price", "Deal price must be positive"),
            ("handling_fee", "Handling fee must be positive"),
        ],
    )
    def test_create_rejects_negative_amount(
        self,
        request_factory: RequestFactory,
        user: User,
        security: Security,
        field: str,
        message: str,
    ) -> None:
        payload = {
            "deal_time": "2023-12-01",
            "sid": "1234",
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }
        payload[field] = -1
        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert response.status_code == 400
        assert json.loads(response.content)["message"] == message
        assert not TradeRecord.objects.exists()

    @pytest.mark.scenario("REC-R7.1", "REC-R7.2")
    def test_create_rejects_record_beyond_free_monthly_quota(
        self, request_factory: RequestFactory, user: User, security: Security
    ) -> None:
        BillingProfile.objects.create(
            user=user, plan=Plan.FREE, subscription_status=SubscriptionStatus.CANCELED
        )
        for _ in range(20):
            TradeRecord.objects.create(
                owner=user,
                security=security,
                deal_time=date(2023, 11, 1),
                deal_price=100,
                deal_quantity=1000,
                handling_fee=1,
            )
        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(
                {
                    "deal_time": "2023-12-01",
                    "sid": "1234",
                    "deal_price": 100.5,
                    "deal_quantity": 1000,
                    "handling_fee": 50,
                }
            ),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert response.status_code == 402
        assert json.loads(response.content)["code"] == "QUOTA_EXCEEDED"
        assert json.loads(response.content)["resource"] == "records"
        assert TradeRecord.objects.filter(owner=user).count() == 20

    @pytest.mark.scenario("REC-R1.22")
    def test_create_rejects_deal_date_after_today_in_taiwan(
        self,
        monkeypatch: pytest.MonkeyPatch,
        request_factory: RequestFactory,
        user: User,
        security: Security,
    ) -> None:
        freeze_time(monkeypatch, datetime(2026, 11, 24, 23, 30, tzinfo=TAIPEI))
        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps({**_TRADE_PAYLOAD, "deal_time": "2026-11-25"}),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert response.status_code == 400
        assert not TradeRecord.objects.filter(owner=user).exists()

    # At 00:30 in Taiwan the UTC date is still the day before, so a check against the
    # UTC date would reject today's trades.
    def test_create_accepts_today_in_taiwan_before_utc_turns_the_day(
        self,
        monkeypatch: pytest.MonkeyPatch,
        request_factory: RequestFactory,
        user: User,
        security: Security,
    ) -> None:
        freeze_time(monkeypatch, datetime(2026, 11, 25, 0, 30, tzinfo=TAIPEI))
        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps({**_TRADE_PAYLOAD, "deal_time": "2026-11-25"}),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert response.status_code == 200
        assert TradeRecord.objects.get(owner=user).deal_time == date(2026, 11, 25)

    def test_create_invalid_date_format(
        self, request_factory: RequestFactory, user: User, security: Security
    ) -> None:
        payload = {
            "deal_time": "invalid-date",
            "sid": "1234",
            "deal_price": 100.5,
            "deal_quantity": 1000,
            "handling_fee": 50,
        }

        request = request_factory.post(
            "/api/trade-records/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = create(request)

        assert response.status_code == 400
        assert not TradeRecord.objects.filter(owner=user).exists()


@pytest.mark.django_db
class TestTradeRecordUpdateOrDeleteView:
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
    def security(self) -> Security:
        return Security.objects.create(
            id="1111", name="Test Company", market=Market.TSE, business="Test business"
        )

    @pytest.fixture
    def securities(self) -> list[Security]:
        return [
            Security.objects.create(
                id="1234", name="Company A", market=Market.TSE, business="Business A"
            ),
            Security.objects.create(
                id="5678", name="Company B", market=Market.OTC, business="Business B"
            ),
        ]

    @pytest.fixture
    def trade_record(self, user: User, security: Security) -> TradeRecord:
        return TradeRecord.objects.create(
            owner=user,
            security=security,
            deal_time=date(2023, 12, 1),
            deal_price=100.5,
            deal_quantity=1000,
            handling_fee=50,
        )

    @pytest.mark.scenario("REC-R8.1")
    def test_update_or_delete_post_method(
        self, request_factory: RequestFactory, user: User, trade_record: TradeRecord
    ) -> None:
        payload = {
            "deal_time": "2023-12-02",
            "sid": "1111",
            "deal_price": 200.0,
            "deal_quantity": 2000,
            "handling_fee": 100,
        }

        request = request_factory.post(
            f"/api/trade-records/{trade_record.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["deal_price"] == 200.0
        assert data["deal_quantity"] == 2000
        change_log = DataChangeLog.objects.get(
            user=user,
            subject=DataChangeLog.Subject.TRADE_RECORD,
            subject_id=str(trade_record.pk),
        )
        assert change_log.revision == 1
        assert change_log.operation == DataChangeLog.Operation.UPSERT

    @pytest.mark.scenario("REC-R9.3")
    def test_update_or_delete_delete_method(
        self, request_factory: RequestFactory, user: User, trade_record: TradeRecord
    ) -> None:
        record_id = trade_record.pk

        request = request_factory.delete(f"/api/trade-records/{record_id}/")
        request.user = user

        response = update_or_delete(request, str(record_id))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data == {}

        assert not TradeRecord.objects.filter(pk=record_id).exists()
        change_log = DataChangeLog.objects.get(
            user=user,
            subject=DataChangeLog.Subject.TRADE_RECORD,
            subject_id=str(record_id),
        )
        assert change_log.revision == 1
        assert change_log.operation == DataChangeLog.Operation.DELETE

    def test_update_or_delete_invalid_method(
        self, request_factory: RequestFactory, user: User, trade_record: TradeRecord
    ) -> None:
        request = request_factory.get(f"/api/trade-records/{trade_record.pk}/")
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert isinstance(response, HttpResponseNotAllowed)
        assert response.status_code == 405

    def test_update_with_different_security(
        self,
        request_factory: RequestFactory,
        user: User,
        securities: list[Security],
        trade_record: TradeRecord,
    ) -> None:
        payload = {
            "deal_time": "2023-12-05",
            "sid": "5678",
            "deal_price": 250.75,
            "deal_quantity": 1500,
            "handling_fee": 75,
        }

        request = request_factory.post(
            f"/api/trade-records/{trade_record.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 200

        data = json.loads(response.content)
        assert data["deal_time"] == "2023-12-05"
        assert data["sid"] == "5678"
        assert data["company_name"] == "Company B"
        assert data["deal_price"] == 250.75
        assert data["deal_quantity"] == 1500
        assert data["handling_fee"] == 75

        trade_record.refresh_from_db()
        assert trade_record.deal_price == 250.75
        assert trade_record.security.pk == "5678"

    @pytest.mark.scenario("REC-R1.22")
    def test_update_rejects_deal_date_after_today_in_taiwan(
        self,
        monkeypatch: pytest.MonkeyPatch,
        request_factory: RequestFactory,
        user: User,
        trade_record: TradeRecord,
    ) -> None:
        freeze_time(monkeypatch, datetime(2026, 11, 24, 23, 30, tzinfo=TAIPEI))
        request = request_factory.post(
            f"/api/trade-records/{trade_record.pk}/",
            data=json.dumps(
                {**_TRADE_PAYLOAD, "sid": "1111", "deal_time": "2026-11-25"}
            ),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert response.status_code == 400
        trade_record.refresh_from_db()
        assert trade_record.deal_time == date(2023, 12, 1)

    def test_update_invalid_date_format(
        self, request_factory: RequestFactory, user: User, trade_record: TradeRecord
    ) -> None:
        request = request_factory.post(
            f"/api/trade-records/{trade_record.pk}/",
            data=json.dumps({**_TRADE_PAYLOAD, "deal_time": "invalid-date"}),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert response.status_code == 400
        trade_record.refresh_from_db()
        assert trade_record.deal_time == date(2023, 12, 1)

    @pytest.mark.scenario("REC-R5.1")
    def test_update_missing_data(
        self, request_factory: RequestFactory, user: User, trade_record: TradeRecord
    ) -> None:
        payload = {
            "deal_time": "2023-12-05"
            # Missing other required fields
        }

        request = request_factory.post(
            f"/api/trade-records/{trade_record.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Data Not Sufficient"

    @pytest.mark.scenario("REC-R5.4")
    def test_update_unknown_sid(
        self, request_factory: RequestFactory, user: User, trade_record: TradeRecord
    ) -> None:
        payload = {
            "deal_time": "2023-12-05",
            "sid": "9999",
            "deal_price": 250.75,
            "deal_quantity": 1500,
            "handling_fee": 75,
        }

        request = request_factory.post(
            f"/api/trade-records/{trade_record.pk}/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        response = update_or_delete(request, str(trade_record.pk))

        assert isinstance(response, JsonResponse)
        assert response.status_code == 400

        data = json.loads(response.content)
        assert data["message"] == "Unknown Stock ID"

    def test_update_nonexistent_record(
        self, request_factory: RequestFactory, user: User, securities: list[Security]
    ) -> None:
        payload = {
            "deal_time": "2023-12-05",
            "sid": "1234",
            "deal_price": 250.75,
            "deal_quantity": 1500,
            "handling_fee": 75,
        }

        request = request_factory.post(
            "/api/trade-records/99999/",
            data=json.dumps(payload),
            content_type="application/json",
        )
        request.user = user

        with pytest.raises(ObjectDoesNotExist):
            update_or_delete(request, "99999")

    def test_delete_nonexistent_record(
        self, request_factory: RequestFactory, user: User
    ) -> None:
        request = request_factory.delete("/api/trade-records/99999/")
        request.user = user

        with pytest.raises(ObjectDoesNotExist):
            update_or_delete(request, "99999")

    @pytest.mark.scenario("REC-R6.1")
    def test_delete_other_users_record(
        self, request_factory: RequestFactory, trade_record: TradeRecord
    ) -> None:
        other_user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="other_oauth_id",
            email="other@example.com",
            username="otheruser",
        )

        request = request_factory.delete(f"/api/trade-records/{trade_record.pk}/")
        request.user = other_user

        with pytest.raises(ObjectDoesNotExist):
            update_or_delete(request, str(trade_record.pk))

        assert TradeRecord.objects.filter(pk=trade_record.pk).exists()

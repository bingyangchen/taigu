from datetime import datetime, timedelta

import pytest
from django.utils import timezone

from main.account import OAuthOrganization
from main.account.models import RefreshToken, User
from main.account.services.tokens import (
    InvalidRefreshTokenError,
    TokenPair,
    issue_token_pair,
    rotate_refresh_token,
)
from main.core.tests.clock import freeze_time


@pytest.mark.django_db
class TestRefreshTokenRotation:
    @pytest.fixture
    def user(self) -> User:
        return User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="test_oauth_id",
            email="test@example.com",
            username="Test User",
        )

    def test_rotate_refresh_token_replaces_current_token(self, user: User) -> None:
        token_pair = issue_token_pair(user)

        replacement = rotate_refresh_token(token_pair.refresh_token)

        assert replacement is not None
        current_token = RefreshToken.objects.get(revoked_at__isnull=False)
        replacement_token = RefreshToken.objects.get(revoked_at__isnull=True)
        assert current_token.revoked_at is not None
        assert current_token.family_id == replacement_token.family_id

    @pytest.mark.scenario("ACCT-R6.1")
    def test_reusing_rotated_token_revokes_family(self, user: User) -> None:
        token_pair = issue_token_pair(user)
        replacement = rotate_refresh_token(token_pair.refresh_token)

        with pytest.raises(InvalidRefreshTokenError):
            rotate_refresh_token(token_pair.refresh_token)

        assert replacement is not None
        assert not RefreshToken.objects.filter(
            family_id=RefreshToken.objects.first().family_id, revoked_at__isnull=True
        ).exists()

    def test_rotate_missing_refresh_token_raises(self) -> None:
        with pytest.raises(InvalidRefreshTokenError):
            rotate_refresh_token("")


@pytest.mark.django_db
class TestRefreshTokenExpiry:
    @pytest.fixture
    def started(self) -> datetime:
        return timezone.now()

    @pytest.fixture
    def tokens(self, started: datetime, monkeypatch: pytest.MonkeyPatch) -> TokenPair:
        freeze_time(monkeypatch, started)
        user = User.objects.create_user(
            oauth_org=OAuthOrganization.GOOGLE,
            oauth_id="deadline-user",
            email="deadline@example.com",
            username="Deadline User",
        )
        return issue_token_pair(user)

    @pytest.mark.scenario("ACCT-R5.6")
    def test_each_rotation_starts_another_30_days(
        self, started: datetime, tokens: TokenPair, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        for day in (1, 30, 59, 88):
            now = started + timedelta(days=day)
            freeze_time(monkeypatch, now)
            tokens = rotate_refresh_token(tokens.refresh_token)
            assert RefreshToken.objects.get(
                revoked_at__isnull=True
            ).expires_at == now + timedelta(days=30)

    @pytest.mark.scenario("ACCT-R5.2")
    def test_token_unused_for_30_days_is_rejected(
        self, started: datetime, tokens: TokenPair, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        freeze_time(monkeypatch, started + timedelta(days=30))

        with pytest.raises(InvalidRefreshTokenError):
            rotate_refresh_token(tokens.refresh_token)

    def test_reusing_an_expired_token_keeps_the_login(
        self, started: datetime, tokens: TokenPair, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """
        A browser that kept an old token, such as one restored from a backup, must not
        end a login that is still in use.
        """
        freeze_time(monkeypatch, started + timedelta(days=20))
        replacement = rotate_refresh_token(tokens.refresh_token)
        freeze_time(monkeypatch, started + timedelta(days=31))

        with pytest.raises(InvalidRefreshTokenError):
            rotate_refresh_token(tokens.refresh_token)

        assert rotate_refresh_token(replacement.refresh_token)

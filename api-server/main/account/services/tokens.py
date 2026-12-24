import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import timedelta

import jwt
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from main.account.models import RefreshToken, User

ACCESS_TOKEN_MAX_AGE = 15 * 60
REFRESH_TOKEN_MAX_AGE = 30 * 24 * 60 * 60


@dataclass(frozen=True)
class TokenPair:
    access_token: str
    refresh_token: str


class InvalidRefreshTokenError(Exception):
    pass


def _make_access_token(user_id: str) -> str:
    expires_at = timezone.now() + timedelta(seconds=ACCESS_TOKEN_MAX_AGE)
    return jwt.encode(
        {"id": user_id, "exp": int(expires_at.timestamp())},
        key=settings.SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )


def _hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode()).hexdigest()


def _create_refresh_token(user: User, *, family_id: uuid.UUID | None = None) -> str:
    raw_token = secrets.token_urlsafe(64)
    RefreshToken.objects.create(
        token_hash=_hash_refresh_token(raw_token),
        user=user,
        family_id=family_id or uuid.uuid4(),
        expires_at=timezone.now() + timedelta(seconds=REFRESH_TOKEN_MAX_AGE),
    )
    return raw_token


def _get_refresh_token(raw_token: str) -> RefreshToken | None:
    """
    An expired token counts as missing whether or not the daily cron job has deleted
    it, so using one never ends the login it came from (ACCT-R6).
    """
    if not raw_token:
        return None

    try:
        return (
            RefreshToken.objects.select_for_update()
            .select_related("user")
            .get(pk=_hash_refresh_token(raw_token), expires_at__gt=timezone.now())
        )
    except RefreshToken.DoesNotExist:
        return None


def _revoke_family(refresh_token: RefreshToken) -> None:
    RefreshToken.objects.filter(
        family_id=refresh_token.family_id, revoked_at__isnull=True
    ).update(revoked_at=timezone.now())


def issue_token_pair(user: User) -> TokenPair:
    raw_refresh_token = _create_refresh_token(user)
    return TokenPair(_make_access_token(str(user.id)), raw_refresh_token)


def revoke_refresh_token(raw_token: str) -> None:
    with transaction.atomic():
        refresh_token = _get_refresh_token(raw_token)
        if refresh_token is not None:
            _revoke_family(refresh_token)


def replace_refresh_token(user: User, raw_token: str) -> TokenPair:
    """Must run in the binding transaction so identity and tokens change together."""
    current_token = _get_refresh_token(raw_token)
    if (
        current_token is None
        or current_token.user_id != user.pk
        or current_token.revoked_at is not None
        or not user.is_active
    ):
        raise InvalidRefreshTokenError

    _revoke_family(current_token)
    return issue_token_pair(user)


def rotate_refresh_token(raw_token: str) -> TokenPair:
    with transaction.atomic():
        current_token = _get_refresh_token(raw_token)
        if current_token is not None:
            # A family has at most one token that is not revoked. It is the current
            # token, unless someone uses an old one again (ACCT-R6).
            _revoke_family(current_token)
            if current_token.revoked_at is None and current_token.user.is_active:
                refresh_token = _create_refresh_token(
                    current_token.user, family_id=current_token.family_id
                )
                return TokenPair(
                    _make_access_token(str(current_token.user.id)), refresh_token
                )
    raise InvalidRefreshTokenError


def delete_expired_refresh_tokens() -> int:
    deleted_count, _ = RefreshToken.objects.filter(
        expires_at__lt=timezone.now()
    ).delete()
    return deleted_count

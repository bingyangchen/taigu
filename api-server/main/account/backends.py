from contextlib import suppress
from datetime import UTC, datetime

import jwt
from django.conf import settings
from django.contrib.auth.backends import BaseBackend
from django.http import HttpRequest

from main.account.models import User


class MyBackend(BaseBackend):
    def authenticate(self, request: HttpRequest, token: str) -> User | None:
        user: User | None = None
        with suppress(Exception):
            claims = jwt.decode(
                token, settings.SECRET_KEY, algorithms=[settings.JWT_ALGORITHM]
            )
            if claims["exp"] > datetime.now(UTC).timestamp():
                # TODO: read from cache
                db_user: User = User.objects.get(pk=claims["id"], is_active=True)
                user = db_user
        request.user = user  # type: ignore
        return user

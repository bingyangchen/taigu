import uuid
from typing import Any

from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db.models import (
    BooleanField,
    CharField,
    DateTimeField,
    EmailField,
    ForeignKey,
    Index,
    Model,
    UUIDField,
)
from django.db.models.deletion import CASCADE

from main.account import OAuthOrganization

USERNAME_MAX_LENGTH = 64
AVATAR_URL_MAX_LENGTH = 2048


class UserManager(BaseUserManager):
    def create_user(
        self,
        oauth_org: str,
        oauth_id: str,
        email: str,
        *,
        is_superuser: bool = False,
        **extra_fields: Any,
    ) -> "User":
        email = UserManager.normalize_email(email)
        user = self.model(
            oauth_org=oauth_org,
            oauth_id=oauth_id,
            email=email,
            is_superuser=is_superuser,
            **extra_fields,
        )
        user.save()
        return user

    def create_superuser(
        self, oauth_org: str, oauth_id: str, email: str, **extra_fields: Any
    ) -> "User":
        return self.create_user(
            oauth_org, oauth_id, email, is_superuser=True, **extra_fields
        )


class User(AbstractUser):
    id = UUIDField(primary_key=True, default=uuid.uuid4)
    oauth_org = CharField(max_length=8, choices=OAuthOrganization.CHOICES)
    oauth_id = CharField(max_length=64)
    email = EmailField(max_length=256, unique=True)
    username = CharField(max_length=USERNAME_MAX_LENGTH)
    avatar_url = CharField(max_length=AVATAR_URL_MAX_LENGTH, blank=True, null=True)
    is_active = BooleanField(db_default=True)  # type: ignore

    # Drop these AbstractUser fields from the model and the table.
    first_name = None
    last_name = None
    is_staff = None

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["oauth_org", "oauth_id", "username"]

    class Meta:
        db_table = "user"
        unique_together = [["oauth_org", "oauth_id"]]
        indexes = [Index(fields=["date_joined"], name="user_date_joined_idx")]

    def __str__(self) -> str:
        return str(self.username)


class RefreshToken(Model):
    token_hash = CharField(primary_key=True, max_length=64)
    user = ForeignKey(User, on_delete=CASCADE, related_name="refresh_tokens")
    family_id = UUIDField(default=uuid.uuid4, db_index=True)
    created_at = DateTimeField(auto_now_add=True)
    expires_at = DateTimeField()
    revoked_at = DateTimeField(blank=True, null=True)

    class Meta:
        db_table = "refresh_token"

    def __str__(self) -> str:
        return f"{self.user_id}_{self.created_at}"

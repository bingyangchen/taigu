import os
from enum import StrEnum
from typing import Annotated, Self

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    StringConstraints,
    model_validator,
)


class Env(StrEnum):
    PROD = "prod"
    DEV = "dev"


class LogLevel(StrEnum):
    DEBUG = "DEBUG"
    INFO = "INFO"
    WARNING = "WARNING"
    ERROR = "ERROR"
    CRITICAL = "CRITICAL"


# A variable copied from example.env but never filled in is an empty string, not a
# missing variable.
_NonEmptyStr = Annotated[str, StringConstraints(min_length=1)]
_OptionalStr = Annotated[str | None, BeforeValidator(lambda value: value or None)]
_OptionalInt = Annotated[int | None, BeforeValidator(lambda value: value or None)]


class EnvironmentVariableManager(BaseModel):
    """
    Pydantic validates only the values it is given, not defaults, so a required variable
    must have no default here.
    """

    # By default, a validation error quotes its input, which here holds every secret. A
    # deploy that fails on a wrong variable prints the error to the public workflow log.
    model_config = ConfigDict(hide_input_in_errors=True)

    ENV: Env
    DB_HOST: _NonEmptyStr
    DB_USER: _NonEmptyStr
    DB_NAME: _NonEmptyStr
    DB_PASSWORD: _NonEmptyStr
    DB_PORT: int
    REDIS_HOST: _NonEmptyStr
    REDIS_PORT: int
    SECRET_KEY: _NonEmptyStr
    GOOGLE_CLIENT_ID: _NonEmptyStr
    GOOGLE_PROJECT_ID: _NonEmptyStr
    GOOGLE_CLIENT_SECRET: _NonEmptyStr
    ECPAY_MERCHANT_ID: _NonEmptyStr
    ECPAY_HASH_KEY: _NonEmptyStr
    ECPAY_HASH_IV: _NonEmptyStr
    LOG_LEVEL: LogLevel
    SQL_LOG: bool

    TUNNEL_HOST: _OptionalStr = None
    TELEGRAM_BOT_TOKEN: _OptionalStr = None
    TELEGRAM_CHAT_ID: _OptionalStr = None
    TELEGRAM_ERROR_TOPIC_ID: _OptionalInt = None

    @model_validator(mode="after")
    def _require_telegram_in_prod(self) -> Self:
        if self.ENV == Env.PROD and not (
            self.TELEGRAM_BOT_TOKEN
            and self.TELEGRAM_CHAT_ID
            and self.TELEGRAM_ERROR_TOPIC_ID
        ):
            raise ValueError(
                "TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, and TELEGRAM_ERROR_TOPIC_ID are "
                "required in prod"
            )
        return self


env = EnvironmentVariableManager.model_validate(os.environ)

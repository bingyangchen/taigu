import os
from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, BeforeValidator, ConfigDict, StringConstraints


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
NonEmptyStr = Annotated[str, StringConstraints(min_length=1)]
OptionalStr = Annotated[str | None, BeforeValidator(lambda value: value or None)]


class EnvironmentVariableManager(BaseModel):
    """
    Pydantic validates only the values it is given, not defaults, so a required variable
    must have no default here.
    """

    # By default, a validation error quotes its input, which here holds every secret. A
    # deploy that fails on a wrong variable prints the error to the public workflow log.
    model_config = ConfigDict(hide_input_in_errors=True)

    ENV: Env
    DB_HOST: NonEmptyStr
    DB_USER: NonEmptyStr
    DB_NAME: NonEmptyStr
    DB_PASSWORD: NonEmptyStr
    DB_PORT: int
    REDIS_HOST: NonEmptyStr
    REDIS_PORT: int
    SECRET_KEY: NonEmptyStr
    GOOGLE_CLIENT_ID: NonEmptyStr
    GOOGLE_PROJECT_ID: NonEmptyStr
    GOOGLE_CLIENT_SECRET: NonEmptyStr
    ECPAY_MERCHANT_ID: NonEmptyStr
    ECPAY_HASH_KEY: NonEmptyStr
    ECPAY_HASH_IV: NonEmptyStr
    LOG_LEVEL: LogLevel
    SQL_LOG: bool

    TUNNEL_HOST: OptionalStr = None


env = EnvironmentVariableManager.model_validate(os.environ)

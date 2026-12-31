import pytest
from pydantic import ValidationError

from main.env import Env, EnvironmentVariableManager, LogLevel

_VARIABLES = {
    "ENV": "dev",
    "DB_HOST": "db",
    "DB_USER": "postgres",
    "DB_NAME": "taigu",
    "DB_PASSWORD": "db-password",
    "DB_PORT": "5432",
    "REDIS_HOST": "redis",
    "REDIS_PORT": "6379",
    "SECRET_KEY": "secret-key",
    "GOOGLE_CLIENT_ID": "google-client-id",
    "GOOGLE_PROJECT_ID": "google-project-id",
    "GOOGLE_CLIENT_SECRET": "google-client-secret",
    "ECPAY_MERCHANT_ID": "12345678",
    "ECPAY_HASH_KEY": "ecpay-hash-key",
    "ECPAY_HASH_IV": "ecpay-hash-iv",
    "LOG_LEVEL": "INFO",
    "SQL_LOG": "0",
}


def _get_invalid_names(variables: dict[str, str]) -> list[str]:
    with pytest.raises(ValidationError) as exc_info:
        EnvironmentVariableManager.model_validate(variables)
    return [str(error["loc"][0]) for error in exc_info.value.errors()]


class TestEnvironmentVariableManager:
    def test_values_are_converted_to_their_types(self) -> None:
        env = EnvironmentVariableManager.model_validate(_VARIABLES)

        assert env.ENV is Env.DEV
        assert env.DB_PORT == 5432
        assert env.REDIS_PORT == 6379
        assert env.LOG_LEVEL is LogLevel.INFO
        assert env.SQL_LOG is False

    def test_every_missing_variable_is_reported_at_once(self) -> None:
        assert _get_invalid_names({}) == list(_VARIABLES)

    def test_every_blank_variable_is_reported_at_once(self) -> None:
        assert _get_invalid_names(dict.fromkeys(_VARIABLES, "")) == list(_VARIABLES)

    @pytest.mark.parametrize("variables", [{}, {"TUNNEL_HOST": ""}])
    def test_tunnel_host_is_optional(self, variables: dict[str, str]) -> None:
        env = EnvironmentVariableManager.model_validate({**_VARIABLES, **variables})

        assert env.TUNNEL_HOST is None

    @pytest.mark.parametrize(
        "missing", ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "TELEGRAM_ERROR_TOPIC_ID"]
    )
    def test_prod_requires_telegram(self, missing: str) -> None:
        """Otherwise nobody would notice that prod sends no error."""
        variables = _VARIABLES | {
            "ENV": "prod",
            "TELEGRAM_BOT_TOKEN": "12345:bot-token",
            "TELEGRAM_CHAT_ID": "67890",
            "TELEGRAM_ERROR_TOPIC_ID": "42",
        }
        env = EnvironmentVariableManager.model_validate(variables)
        assert env.ENV is Env.PROD
        assert env.TELEGRAM_ERROR_TOPIC_ID == 42

        with pytest.raises(ValidationError, match=missing):
            EnvironmentVariableManager.model_validate(variables | {missing: ""})

    def test_errors_do_not_contain_any_value(self) -> None:
        """A failed deploy prints the error to the public workflow log."""
        variables = {**_VARIABLES, "DB_PORT": "not-a-port"}
        del variables["DB_HOST"]

        with pytest.raises(ValidationError) as exc_info:
            EnvironmentVariableManager.model_validate(variables)

        message = str(exc_info.value)
        assert "DB_HOST" in message
        assert "DB_PORT" in message
        assert "input_value" not in message
        assert "not-a-port" not in message

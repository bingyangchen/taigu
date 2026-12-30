from typing import Self
from unittest.mock import Mock, patch

import pytest
from pydantic import BaseModel, ValidationError

from main.core.cache import BaseCacheManager, get_redis_connection


class ValueModelForTesting(BaseModel):
    value: str = ""

    @classmethod
    def model_validate(cls, value: str) -> "Self":
        if isinstance(value, str):
            return cls(value=value)
        return super().model_validate(value)


class TestBaseCacheManager:
    class ConcreteCacheManager(BaseCacheManager[ValueModelForTesting]):
        pass

    @pytest.fixture
    def cache_manager(self) -> ConcreteCacheManager:
        return self.ConcreteCacheManager()

    def test_init(self) -> None:
        manager = self.ConcreteCacheManager()
        assert hasattr(manager, "_value_validator_model")

    def test_cache_key_generation(self) -> None:
        manager = self.ConcreteCacheManager()
        cache_key = manager._BaseCacheManager__gen_cache_key("test_id")
        assert cache_key == "ConcreteCacheManager:test_id"

    @patch("main.core.cache.cache")
    def test_get_calls_django_cache_get(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        cached_value = ValueModelForTesting(value="cached_value")
        mock_cache.get.return_value = cached_value

        result = cache_manager.get("test_id")

        mock_cache.get.assert_called_once_with("ConcreteCacheManager:test_id")
        assert result == cached_value

    @patch("main.core.cache.cache")
    def test_get_returns_none_when_cache_miss(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        mock_cache.get.return_value = None

        result = cache_manager.get("test_id")

        mock_cache.get.assert_called_once_with("ConcreteCacheManager:test_id")
        assert result is None

    @patch("main.core.cache.cache")
    def test_set_calls_django_cache_set(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        test_value = ValueModelForTesting(value="test_value")
        test_timeout = 3600

        cache_manager.set("test_id", test_value, test_timeout)

        mock_cache.set.assert_called_once_with(
            "ConcreteCacheManager:test_id", test_value, test_timeout
        )

    @patch("main.core.cache.cache")
    def test_set_with_invalid_value(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        test_value = 123
        test_timeout = 3600

        with pytest.raises(ValidationError):
            cache_manager.set("test_id", test_value, test_timeout)

    @patch("main.core.cache.cache")
    def test_full_cache_workflow(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        test_value = ValueModelForTesting(value="workflow_test_value")
        test_timeout = 1800

        cache_manager.set("test_id", test_value, test_timeout)
        mock_cache.set.assert_called_once_with(
            "ConcreteCacheManager:test_id", test_value, test_timeout
        )

        mock_cache.get.return_value = test_value
        result = cache_manager.get("test_id")

        mock_cache.get.assert_called_once_with("ConcreteCacheManager:test_id")
        assert result == test_value

    @patch("main.core.cache.cache")
    def test_delete_calls_django_cache_delete(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        cache_manager.delete("test_id")

        mock_cache.delete.assert_called_once_with("ConcreteCacheManager:test_id")

    @patch("main.core.cache.cache")
    def test_delete_many_calls_django_cache_delete_many(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        cache_manager.delete_many(["id_a", "id_b"])

        mock_cache.delete_many.assert_called_once_with(
            ["ConcreteCacheManager:id_a", "ConcreteCacheManager:id_b"]
        )

    @patch("main.core.cache.cache")
    def test_delete_many_skips_empty_list(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        cache_manager.delete_many([])

        mock_cache.delete_many.assert_not_called()

    @patch("main.core.cache.cache")
    def test_validation_called_before_cache_set(
        self, mock_cache: Mock, cache_manager: ConcreteCacheManager
    ) -> None:
        invalid_value = 123

        with pytest.raises(ValidationError):
            cache_manager.set("test_id", invalid_value, 3600)

        mock_cache.set.assert_not_called()


def test_a_deleted_client_leaves_the_shared_connections_open() -> None:
    """A Google login deletes one while other threads can be waiting for a reply."""
    client = get_redis_connection()
    connection_id = client.client_id()

    get_redis_connection().ping()

    assert client.client_id() == connection_id

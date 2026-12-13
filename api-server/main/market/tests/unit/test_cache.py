from datetime import date
from unittest.mock import Mock, patch

import pytest
from pydantic import ValidationError

from main.market.cache import (
    IntradayPricePoint,
    IntradayPrices,
    IntradayPricesCacheManager,
)


class TestIntradayPricePoint:
    def test_valid_point_data_creation(self) -> None:
        point_data = IntradayPricePoint(
            date=date(2023, 12, 1), price=100.5, fluct_price=2.3
        )

        assert point_data.date == date(2023, 12, 1)
        assert point_data.price == 100.5
        assert point_data.fluct_price == 2.3

    def test_point_data_validation(self) -> None:
        with pytest.raises(ValidationError):
            IntradayPricePoint(
                date=date(2023, 12, 1),
                price=100.5,
                fluct_price=2.3,
                extra_field="not_allowed",  # type: ignore
            )

        with pytest.raises(ValidationError):
            IntradayPricePoint(
                price=100.5,  # type: ignore
                fluct_price=2.3,
            )

        # Strict mode rejects a date string that lax mode would parse.
        with pytest.raises(ValidationError):
            IntradayPricePoint(
                date="2023-12-01",  # type: ignore
                price=100.5,
                fluct_price=2.3,
            )

    def test_point_data_model_dump(self) -> None:
        point_data = IntradayPricePoint(
            date=date(2023, 12, 1), price=100.5, fluct_price=2.3
        )

        dumped = point_data.model_dump()
        expected = {"date": date(2023, 12, 1), "price": 100.5, "fluct_price": 2.3}

        assert dumped == expected


class TestIntradayPrices:
    def test_valid_time_series_creation(self) -> None:
        point_data_1 = IntradayPricePoint(
            date=date(2023, 12, 1), price=100.5, fluct_price=2.3
        )
        point_data_2 = IntradayPricePoint(
            date=date(2023, 12, 1), price=102.8, fluct_price=4.6
        )

        time_series = IntradayPrices(data={30: point_data_1, 60: point_data_2})

        assert len(time_series.data) == 2
        assert time_series.data[30] == point_data_1
        assert time_series.data[60] == point_data_2

    def test_empty_time_series(self) -> None:
        time_series = IntradayPrices(data={})

        assert len(time_series.data) == 0
        assert time_series.data == {}

    def test_time_series_validation(self) -> None:
        with pytest.raises(ValidationError):
            IntradayPrices(
                data={},
                extra_field="not_allowed",  # type: ignore
            )

        with pytest.raises(ValidationError):
            IntradayPrices(
                data="invalid_data"  # type: ignore
            )

        with pytest.raises(ValidationError):
            IntradayPrices(
                data={
                    30: "invalid_point_data"  # type: ignore
                }
            )

    def test_time_series_model_dump(self) -> None:
        point_data = IntradayPricePoint(
            date=date(2023, 12, 1), price=100.5, fluct_price=2.3
        )

        time_series = IntradayPrices(data={30: point_data})

        dumped = time_series.model_dump()
        expected = {
            "data": {
                30: {"date": date(2023, 12, 1), "price": 100.5, "fluct_price": 2.3}
            }
        }

        assert dumped == expected


class TestIntradayPricesCacheManager:
    @pytest.fixture
    def cache_manager(self) -> IntradayPricesCacheManager:
        return IntradayPricesCacheManager()

    def test_cache_manager_initialization(
        self, cache_manager: IntradayPricesCacheManager
    ) -> None:
        assert cache_manager._value_validator_model == IntradayPrices

    def test_cache_manager_inheritance(self) -> None:
        cache_manager = IntradayPricesCacheManager()

        assert hasattr(cache_manager, "get")
        assert hasattr(cache_manager, "set")

    @patch("main.core.cache.cache")
    def test_cache_manager_set_operation(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        point_data = IntradayPricePoint(
            date=date(2023, 12, 1), price=100.5, fluct_price=2.3
        )

        time_series = IntradayPrices(data={30: point_data})

        cache_manager.set("test_sid", time_series, 300)

        mock_cache.set.assert_called_once_with(
            "IntradayPricesCacheManager:test_sid", time_series, 300
        )

    @patch("main.core.cache.cache")
    def test_cache_manager_get_operation(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        point_data = IntradayPricePoint(
            date=date(2023, 12, 1), price=100.5, fluct_price=2.3
        )

        expected_time_series = IntradayPrices(data={30: point_data})

        mock_cache.get.return_value = expected_time_series

        result = cache_manager.get("test_sid")

        mock_cache.get.assert_called_once_with("IntradayPricesCacheManager:test_sid")
        assert result == expected_time_series

    @patch("main.core.cache.cache")
    def test_cache_manager_get_none(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        mock_cache.get.return_value = None

        result = cache_manager.get("test_sid")

        mock_cache.get.assert_called_once_with("IntradayPricesCacheManager:test_sid")
        assert result is None

    @patch("main.core.cache.cache")
    def test_cache_manager_delete_operation(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        cache_manager.delete("test_sid")

        mock_cache.delete.assert_called_once_with("IntradayPricesCacheManager:test_sid")

    @patch("main.core.cache.cache")
    def test_cache_manager_delete_many_operation(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        cache_manager.delete_many(["2330", "2317"])

        mock_cache.delete_many.assert_called_once_with(
            ["IntradayPricesCacheManager:2330", "IntradayPricesCacheManager:2317"]
        )

    @patch("main.core.cache.cache")
    def test_cache_manager_delete_many_skips_empty_list(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        cache_manager.delete_many([])

        mock_cache.delete_many.assert_not_called()

    @patch("main.core.cache.cache")
    def test_cache_manager_validation_error(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        invalid_data = "invalid_time_series_data"

        with pytest.raises(ValidationError):
            cache_manager.set("test_sid", invalid_data, 300)  # type: ignore

        mock_cache.set.assert_not_called()

    @patch("main.core.cache.cache")
    def test_cache_manager_full_workflow(
        self, mock_cache: Mock, cache_manager: IntradayPricesCacheManager
    ) -> None:
        point_data = IntradayPricePoint(
            date=date(2023, 12, 1), price=150.75, fluct_price=5.25
        )
        time_series = IntradayPrices(data={30: point_data, 60: point_data})
        sid = "WORKFLOW_TEST"

        cache_manager.set(sid, time_series, 300)
        mock_cache.set.assert_called_once_with(
            f"IntradayPricesCacheManager:{sid}", time_series, 300
        )

        mock_cache.get.return_value = time_series
        result = cache_manager.get(sid)
        mock_cache.get.assert_called_once_with(f"IntradayPricesCacheManager:{sid}")
        assert result == time_series

        cache_manager.delete(sid)
        mock_cache.delete.assert_called_once_with(f"IntradayPricesCacheManager:{sid}")

from datetime import date

import pytest

from main.market.services.exchange_api import roc_date_string_to_date


class TestRocDateStringToDate:
    def test_roc_date_string_to_date_valid(self) -> None:
        result = roc_date_string_to_date("1121130")
        expected = date(2023, 11, 30)
        assert result == expected

    def test_roc_date_string_to_date_different_date(self) -> None:
        result = roc_date_string_to_date("1100101")
        expected = date(2021, 1, 1)
        assert result == expected

    def test_roc_date_string_to_date_leap_year(self) -> None:
        result = roc_date_string_to_date("1090229")
        expected = date(2020, 2, 29)
        assert result == expected

    def test_roc_date_string_to_date_invalid_format(self) -> None:
        with pytest.raises(ValueError):
            roc_date_string_to_date("invalid")

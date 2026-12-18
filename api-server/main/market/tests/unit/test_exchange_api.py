from datetime import date

import pytest

from main.market.services.exchange_api import parse_roc_date


class TestParseRocDate:
    def test_valid(self) -> None:
        result = parse_roc_date("1121130")
        expected = date(2023, 11, 30)
        assert result == expected

    def test_different_date(self) -> None:
        result = parse_roc_date("1100101")
        expected = date(2021, 1, 1)
        assert result == expected

    def test_leap_year(self) -> None:
        result = parse_roc_date("1090229")
        expected = date(2020, 2, 29)
        assert result == expected

    def test_invalid_format(self) -> None:
        with pytest.raises(ValueError):
            parse_roc_date("invalid")

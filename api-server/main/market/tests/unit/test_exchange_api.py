from datetime import date

import pytest

from main.market.services.exchange_api import parse_roc_date


class TestParseRocDate:
    def test_valid(self) -> None:
        result = parse_roc_date("1121130")

        assert result == date(2023, 11, 30)

    def test_different_date(self) -> None:
        result = parse_roc_date("1100101")

        assert result == date(2021, 1, 1)

    def test_leap_year(self) -> None:
        result = parse_roc_date("1090229")

        assert result == date(2020, 2, 29)

    def test_invalid_format(self) -> None:
        with pytest.raises(ValueError, match="invalid literal for int"):
            parse_roc_date("invalid")

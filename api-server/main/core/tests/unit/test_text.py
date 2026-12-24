import pytest
from django.core.exceptions import ValidationError

from main.core.text import clean_text


@pytest.mark.parametrize(
    ("value", "cleaned"),
    [
        ("  9 月退佣\n", "9 月退佣"),
        ("   ", ""),
        ("", ""),
        (None, ""),
        (f" {'測' * 5000} ", "測" * 5000),
    ],
)
def test_text_that_fits_is_trimmed(value: str | None, cleaned: str) -> None:
    assert clean_text(value, "內容", 5000) == cleaned


def test_text_that_is_too_long_is_rejected() -> None:
    with pytest.raises(ValidationError) as error:
        clean_text("測" * 5001, "內容", 5000)

    assert error.value.messages == ["內容不能超過 5,000 個字。"]


@pytest.mark.parametrize("value", [123, 0, False, ["9 月退佣"], {}])
def test_a_value_that_is_not_text_is_rejected(value: object) -> None:
    with pytest.raises(ValidationError) as error:
        clean_text(value, "內容", 5000)

    assert error.value.messages == ["內容需為文字。"]

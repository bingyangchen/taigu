import pytest

from main.core.text import NotTextError, TextTooLongError, clean_text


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
    assert clean_text(value, 5000) == cleaned


def test_text_that_is_too_long_is_rejected() -> None:
    with pytest.raises(TextTooLongError):
        clean_text("測" * 5001, 5000)


@pytest.mark.parametrize("value", [123, 0, False, ["9 月退佣"], {}])
def test_a_value_that_is_not_text_is_rejected(value: object) -> None:
    with pytest.raises(NotTextError):
        clean_text(value, 5000)

from django.core.exceptions import ValidationError


def clean_text(value: object, field_name: str, max_length: int) -> str:
    """
    Return the text without the spaces around it, or an empty text for None.

    Raises:
        ValidationError: With a message for the user, when `value` is not text or is
            longer than `max_length`.
    """
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValidationError(f"{field_name}需為文字。")
    text = value.strip()
    if len(text) > max_length:
        raise ValidationError(f"{field_name}不能超過 {max_length:,} 個字。")
    return text

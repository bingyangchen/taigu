class NotTextError(Exception):
    pass


class TextTooLongError(Exception):
    pass


def clean_text(value: object, max_length: int) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise NotTextError
    text = value.strip()
    if len(text) > max_length:
        raise TextTooLongError
    return text

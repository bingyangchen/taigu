from collections.abc import Callable


def skip_api_version_check(func: Callable) -> Callable:
    """See "API 版本號怎麼傳給後端" in docs/specs/architecture/deployment.md."""
    func.skips_api_version_check = True
    return func

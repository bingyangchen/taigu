from collections.abc import Callable


def skip_api_version_check(func: Callable) -> Callable:
    """
    Every endpoint that something other than the frontend calls needs this. See
    "API 版本號怎麼傳給後端" in docs/specs/architecture/deployment.md.
    """
    func.skips_api_version_check = True
    return func

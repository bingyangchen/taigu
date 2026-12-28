from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET

from main.core.decorators.api_version import skip_api_version_check


@skip_api_version_check
@require_GET
def health(request: HttpRequest) -> JsonResponse:
    return JsonResponse({"status": "ok"})

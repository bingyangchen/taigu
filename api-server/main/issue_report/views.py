import json
from http import HTTPStatus

from django.core.exceptions import ValidationError
from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_POST

from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.core.text import clean_text
from main.issue_report.models import BODY_MAX_LENGTH, IssueReport
from main.usage.models import Platform


@require_POST
@require_login
@rate_limit(rate=1 / 600, capacity=10)  # ISSUE-R8
def create_issue_report(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)
    try:
        body = clean_text(payload.get("body"), "內容", BODY_MAX_LENGTH)
    except ValidationError as e:
        return JsonResponse({"message": e.messages[0]}, status=HTTPStatus.BAD_REQUEST)
    if not body:
        return JsonResponse(
            {"message": "內容不能是空白。"}, status=HTTPStatus.BAD_REQUEST
        )

    platform = payload.get("platform")
    report = IssueReport.objects.create(
        user=request.user,
        body=body,
        # An unknown platform is dropped instead of rejected, because what the user
        # wrote matters more than the platform.
        platform=platform if platform in Platform.values else None,
        user_agent=request.headers.get("User-Agent"),
    )
    return JsonResponse(
        {
            "id": report.pk,
            "body": report.body,
            "created_at": report.created_at.isoformat(),
        }
    )

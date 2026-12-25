import json
from http import HTTPStatus

from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_POST

from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.core.text import NotTextError, TextTooLongError, clean_text
from main.issue_report.models import BODY_MAX_LENGTH, IssueReport
from main.usage.models import Platform


@require_POST
@require_login
@rate_limit(rate=1 / (10 * 60), capacity=10)
def create_issue_report(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body)
    try:
        body = clean_text(payload.get("body"), BODY_MAX_LENGTH)
    except NotTextError:
        return JsonResponse(
            {"message": "內容需為文字。"}, status=HTTPStatus.BAD_REQUEST
        )
    except TextTooLongError:
        return JsonResponse(
            {"message": f"內容不能超過 {BODY_MAX_LENGTH:,} 個字。"},
            status=HTTPStatus.BAD_REQUEST,
        )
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

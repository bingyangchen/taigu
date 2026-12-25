from main.account.models import User
from main.core.models import DataChangeLog

_MAX_CHANGES_BEHIND = 1000


def append_data_change_log(
    *,
    user: User,
    subject: DataChangeLog.Subject,
    subject_id: str | int,
    operation: DataChangeLog.Operation,
) -> DataChangeLog:
    User.objects.select_for_update().get(pk=user.pk)
    last_revision = get_last_revision(user=user, subject=subject)
    return DataChangeLog.objects.create(
        user=user,
        subject=subject,
        subject_id=str(subject_id),
        revision=last_revision + 1,
        operation=operation,
    )


def get_last_revision(*, user: User, subject: DataChangeLog.Subject) -> int:
    return (
        DataChangeLog.objects.filter(user=user, subject=subject)
        .order_by("-revision")
        .values_list("revision", flat=True)
        .first()
        or 0
    )


def get_changes_since(
    *,
    user: User,
    subject: DataChangeLog.Subject,
    since_revision: int,
    last_revision: int,
) -> list[DataChangeLog] | None:
    if last_revision - since_revision > _MAX_CHANGES_BEHIND:
        return None
    changes = list(
        DataChangeLog.objects.filter(
            user=user, subject=subject, revision__range=(since_revision, last_revision)
        ).order_by("revision")
    )
    is_synced_change_in_log = bool(changes) and changes[0].revision == since_revision
    return changes[1:] if is_synced_change_in_log else None

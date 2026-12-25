from django.db.models import CASCADE, PROTECT, CharField, ForeignKey

from main.account.models import User
from main.core.models import CreateUpdateDateModel
from main.market.models import Security

NOTE_MAX_LENGTH = 4096


class StockMemo(CreateUpdateDateModel):
    owner: User = ForeignKey(
        User, on_delete=CASCADE, related_name="stock_memos", db_index=False
    )  # type: ignore
    security: Security = ForeignKey(
        Security, on_delete=PROTECT, related_name="memos", db_index=False
    )  # type: ignore
    note = CharField(max_length=NOTE_MAX_LENGTH, db_default="")

    class Meta:
        db_table = "stock_memo"
        unique_together = [["owner", "security"]]

    def __str__(self) -> str:
        return f"{self.owner.username}_{self.security_id}"

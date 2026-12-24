from django.db.models import (
    CASCADE,
    CharField,
    DateField,
    ForeignKey,
    PositiveBigIntegerField,
)

from main.account.models import User
from main.core.models import CreateUpdateDateModel

MEMO_MAX_LENGTH = 100


class HandlingFeeDiscountRecord(CreateUpdateDateModel):
    owner: User = ForeignKey(  # type: ignore
        User,
        on_delete=CASCADE,
        related_name="handling_fee_discount_records",
        db_index=True,
    )
    amount = PositiveBigIntegerField()
    date = DateField(db_index=True)
    memo = CharField(max_length=MEMO_MAX_LENGTH, db_default="")

    class Meta:
        db_table = "handling_fee_discount_record"

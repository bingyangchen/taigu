import logging
from datetime import date, datetime, timedelta
from time import sleep

import requests
from django.db import connection, transaction
from django.db.models import BigIntegerField, Max
from django.db.models.functions import Coalesce, Greatest
from django.utils import timezone

from main.market import MARKET_CLOSE_MINUTE, Market, ThirdPartyApi
from main.market.models import (
    MarketIndexHistory,
    MarketIndexPerMinute,
    NowInMicroseconds,
    Security,
)
from main.market.services.exchange_api import (
    PAST_DATA_REQUEST_INTERVAL_SECONDS,
    TWSE_NO_DATA_MESSAGE,
    parse_roc_date,
)

logger = logging.getLogger(__name__)


def update_market_indices_history() -> None:
    today = timezone.localdate()
    last_points = list(
        MarketIndexPerMinute.objects.filter(date=today)
        .order_by("market", "-number")
        .distinct("market")
    )
    to_create_batch = [
        MarketIndexHistory(market=point.market, date=today, close_price=point.price)
        for point in last_points
    ]
    _store_market_index_closes(to_create_batch)
    logger.info(
        "Stored the closing indices of %s: %s.",
        today,
        {close.market: close.close_price for close in to_create_batch},
    )

    markets_without_close = set(Market.ALL) - {
        point.market for point in last_points if point.number == MARKET_CLOSE_MINUTE
    }
    # No security has a quote of a day the market is closed.
    if markets_without_close and Security.objects.filter(quote_date=today).exists():
        logger.error(
            "The closing index of %s on %s is missing or wrong, because no index was "
            "stored at the close. Correct it tomorrow with "
            "correct_market_indices_history.",
            sorted(markets_without_close),
            today,
        )


def correct_market_indices_history(since: date) -> None:
    """
    Fetches every month before writing anything, so that a failed request leaves
    the stored closing indices as they were.
    """
    today = timezone.localdate()
    if since > today:
        raise ValueError(f"{since} is after today")

    logger.info("Correcting the closing indices from %s to %s.", since, today)
    corrected_closes = []
    month = since.replace(day=1)
    while month <= today:
        for market, fetch_month_closes in _MARKET_TO_INDEX_CLOSES_FETCHER.items():
            corrected_closes.extend(
                MarketIndexHistory(market=market, date=day, close_price=close)
                for day, close in fetch_month_closes(month).items()
                if since <= day <= today
            )
            sleep(PAST_DATA_REQUEST_INTERVAL_SECONDS)
        month = (month + timedelta(days=31)).replace(day=1)

    _store_market_index_closes(corrected_closes)
    logger.info(
        "Wrote %d closing indices from %s to %s.", len(corrected_closes), since, today
    )


def get_last_market_index_history_revision() -> int:
    return MarketIndexHistory.objects.aggregate(Max("revision"))["revision__max"] or 0


def _store_market_index_closes(closes: list[MarketIndexHistory]) -> None:
    if not closes:
        return

    with transaction.atomic():
        # Writers take revisions and commit one at a time, so a client never
        # misses a write whose revision is below the one it has synced to.
        # Reads are not blocked.
        with connection.cursor() as cursor:
            cursor.execute(
                f"LOCK TABLE {MarketIndexHistory._meta.db_table} "
                "IN SHARE ROW EXCLUSIVE MODE"
            )

        # The write time keeps revisions growing after the database is restored
        # from a backup, so a client whose revision was taken before the restore
        # still receives later writes. The next number after the largest one
        # keeps revisions growing if the clock moves back.
        revision = MarketIndexHistory.objects.aggregate(
            revision=Greatest(
                Coalesce(Max("revision"), 0) + 1,
                NowInMicroseconds(),
                output_field=BigIntegerField(),
            )
        )["revision"]
        for close in closes:
            close.revision = revision
        MarketIndexHistory.objects.bulk_create(
            closes,
            update_conflicts=True,
            update_fields=["close_price", "revision"],
            unique_fields=["market", "date"],
        )


def _fetch_tse_index_closes(month: date) -> dict[date, float]:
    response = requests.get(
        ThirdPartyApi.market_index_by_month[Market.TSE],
        params={"date": month.strftime("%Y%m%d"), "response": "json"},
        timeout=20,
    )
    response.raise_for_status()
    payload: dict = response.json()
    if "data" not in payload:
        if TWSE_NO_DATA_MESSAGE in payload.get("stat", ""):
            return {}
        raise ValueError(f"Unexpected response: {payload}")

    fields: list[str] = payload["fields"]
    date_index = fields.index("日期")
    close_index = fields.index("收盤指數")
    return {
        parse_roc_date(row[date_index].replace("/", "")): float(
            row[close_index].replace(",", "")
        )
        for row in payload["data"]
    }


def _fetch_otc_index_closes(month: date) -> dict[date, float]:
    response = requests.get(
        ThirdPartyApi.market_index_by_month[Market.OTC],
        params={"date": month.strftime("%Y/%m/%d"), "response": "json"},
        timeout=20,
    )
    response.raise_for_status()
    payload: dict = response.json()
    try:
        [table] = payload["tables"]
    except (KeyError, ValueError) as e:
        raise ValueError(f"Unexpected response: {payload}") from e

    fields: list[str] = table["fields"]
    date_index = fields.index("日期")
    close_index = fields.index("收市")
    return {
        datetime.strptime(row[date_index], "%Y/%m/%d").date(): float(
            row[close_index].replace(",", "")
        )
        for row in table["data"]
    }


_MARKET_TO_INDEX_CLOSES_FETCHER = {
    Market.TSE: _fetch_tse_index_closes,
    Market.OTC: _fetch_otc_index_closes,
}

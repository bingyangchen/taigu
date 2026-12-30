import logging
from dataclasses import dataclass
from datetime import date, timedelta
from time import sleep
from typing import NamedTuple

import requests
from django.db import transaction
from django.utils import timezone
from requests import RequestException

from main.market import Frequency, Market, ThirdPartyApi
from main.market.models import History, Security
from main.market.services.exchange_api import (
    PAST_DATA_REQUEST_INTERVAL_SECONDS,
    TWSE_NO_DATA_MESSAGE,
)
from main.market.services.market_index_history import update_market_indices_history

logger = logging.getLogger(__name__)

_HISTORY_RETENTION = timedelta(days=365)
_CORRECTION_ATTEMPTS = 3


@dataclass(frozen=True)
class _DailyQuoteSource:
    date_format: str
    query_type: str
    sid_field: str
    close_price_field: str
    quantity_field: str


class _DailyQuote(NamedTuple):
    quantity: int
    close_price: float


_MARKET_TO_DAILY_QUOTE_SOURCE = {
    Market.TSE: _DailyQuoteSource(
        date_format="%Y%m%d",
        query_type="ALLBUT0999",
        sid_field="證券代號",
        close_price_field="收盤價",
        quantity_field="成交股數",
    ),
    Market.OTC: _DailyQuoteSource(
        date_format="%Y/%m/%d",
        query_type="EW",
        sid_field="代號",
        close_price_field="收盤",
        quantity_field="成交股數",
    ),
}


def update_securities_history() -> None:
    today = timezone.localdate()
    to_create_batch = [
        History(
            security_id=security.pk,
            frequency=Frequency.DAILY,
            date=security.quote_date,
            quantity=security.quantity,
            close_price=security.price,
        )
        for security in Security.objects.filter(quote_date=today, quantity__gt=0)
    ]
    History.objects.bulk_create(
        to_create_batch,
        update_conflicts=True,
        update_fields=["quantity", "close_price"],
        unique_fields=["security_id", "frequency", "date"],
    )

    deleted_count, _ = History.objects.filter(
        date__lt=today - _HISTORY_RETENTION
    ).delete()
    logger.info(
        "Stored %d daily closes of %s and deleted %d older than %s.",
        len(to_create_batch),
        today,
        deleted_count,
        today - _HISTORY_RETENTION,
    )

    update_market_indices_history()


def correct_securities_history(since: date) -> list[date]:
    """
    Returns the dates left as they were, because the closes of a market could not be
    fetched or are not published yet.
    """
    today = timezone.localdate()
    if not today - _HISTORY_RETENTION <= since <= today:
        raise ValueError(f"{since} is not within the retention period of daily closes")

    logger.info("Correcting the daily closes from %s to %s.", since, today)
    pending_days = [since + timedelta(days=n) for n in range((today - since).days + 1)]
    # About 1 in 100 dates fails once and succeeds when sent again (seen on the TPEx
    # website), so without this almost every run over a year would need a rerun.
    for _ in range(_CORRECTION_ATTEMPTS):
        pending_days = [day for day in pending_days if not _correct_daily_closes(day)]
    return pending_days


def _correct_daily_closes(day: date) -> bool:
    id_to_quote = _fetch_published_quotes(day)
    # Once for both requests, because each market has its own rate limit.
    sleep(PAST_DATA_REQUEST_INTERVAL_SECONDS)
    if id_to_quote is None:
        return False
    if id_to_quote:
        _replace_daily_closes(day, id_to_quote)
    return True


def _fetch_published_quotes(day: date) -> dict[str, _DailyQuote] | None:
    """
    Returns the quotes of both markets, which are empty for a closed date, or None
    when those of a market are missing.
    """
    try:
        market_to_quotes = {
            market: _fetch_daily_quotes(market, day) for market in Market.ALL
        }
    # Only a failed request is left for a rerun; a response in an unknown format
    # raises, because a rerun cannot fix it.
    except RequestException as e:
        logger.warning("Failed to fetch the closes of %s: %r", day, e)
        return None

    has_traded = (
        any(market_to_quotes.values())
        or Security.objects.filter(quote_date=day).exists()
    )
    if has_traded and not all(market_to_quotes.values()):
        logger.warning("Not every market has published its closes of %s.", day)
        return None

    return {
        security_id: quote
        for id_to_quote in market_to_quotes.values()
        for security_id, quote in id_to_quote.items()
    }


def _replace_daily_closes(day: date, id_to_quote: dict[str, _DailyQuote]) -> None:
    security_ids = set(
        Security.objects.filter(pk__in=id_to_quote).values_list("pk", flat=True)
    )
    with transaction.atomic():
        closes = History.objects.filter(frequency=Frequency.DAILY, date=day)
        id_to_old_close = dict(closes.values_list("security_id", "close_price"))
        History.objects.bulk_create(
            [
                History(
                    security_id=security_id,
                    frequency=Frequency.DAILY,
                    date=day,
                    quantity=id_to_quote[security_id].quantity,
                    close_price=id_to_quote[security_id].close_price,
                )
                for security_id in security_ids
            ],
            update_conflicts=True,
            update_fields=["quantity", "close_price"],
            unique_fields=["security_id", "frequency", "date"],
        )
        deleted_count, _ = closes.filter(quantity=0).delete()
        last_price_count = _correct_last_prices(day, id_to_quote)
    logger.info(
        "Closes of %s: %d corrected, %d added, %d deleted; %d last prices corrected.",
        day,
        sum(
            id_to_old_close[security_id] != id_to_quote[security_id].close_price
            for security_id in security_ids & id_to_old_close.keys()
        ),
        len(security_ids - id_to_old_close.keys()),
        deleted_count,
        last_price_count,
    )


def _correct_last_prices(day: date, id_to_quote: dict[str, _DailyQuote]) -> int:
    corrected_count = 0
    for security_id, price, fluct_price in Security.objects.filter(
        quote_date=day, pk__in=id_to_quote
    ).values_list("pk", "price", "fluct_price"):
        close_price = id_to_quote[security_id].close_price
        if price == close_price:
            continue

        # The UPDATE itself checks that no newer quote has arrived. See "Scheduler
        # 執行的 Cron Job" in docs/specs/architecture/deployment.md.
        corrected_count += Security.objects.filter(
            pk=security_id, quote_date=day, price=price
        ).update(
            price=close_price, fluct_price=round(fluct_price + close_price - price, 2)
        )
    return corrected_count


def _fetch_daily_quotes(market: str, day: date) -> dict[str, _DailyQuote]:
    source = _MARKET_TO_DAILY_QUOTE_SOURCE[market]
    response = requests.get(
        ThirdPartyApi.daily_quotes_by_date[market],
        params={
            "date": day.strftime(source.date_format),
            "type": source.query_type,
            "response": "json",
        },
        timeout=20,
    )
    response.raise_for_status()
    payload: dict = response.json()
    # TWSE sends no tables for a closed date; TPEx sends the tables empty.
    if "tables" not in payload:
        if TWSE_NO_DATA_MESSAGE in payload.get("stat", ""):
            return {}
        raise ValueError(f"Unexpected response: {payload}")

    quote_tables = [
        table
        for table in payload["tables"]
        if source.sid_field in (table.get("fields") or [])
    ]
    if not quote_tables:
        raise ValueError(f"No table of daily quotes in the response: {payload}")

    sid_to_quote: dict[str, _DailyQuote] = {}
    for table in quote_tables:
        fields: list[str] = table["fields"]
        sid_index = fields.index(source.sid_field)
        close_price_index = fields.index(source.close_price_field)
        quantity_index = fields.index(source.quantity_field)
        for row in table["data"]:
            try:
                close_price = float(row[close_price_index].replace(",", ""))
            # For a stock that did not trade, TWSE sends "--" and TPEx sends " ---".
            except ValueError:
                continue

            sid_to_quote[row[sid_index].strip()] = _DailyQuote(
                quantity=int(row[quantity_index].replace(",", "")),
                close_price=close_price,
            )
    return sid_to_quote

import logging
from dataclasses import dataclass
from datetime import date, timedelta
from time import sleep
from typing import NamedTuple

import requests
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
        for security in Security.objects.filter(quote_date=today)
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


def backfill_all_securities_history() -> list[tuple[str, date]]:
    today = timezone.localdate()
    since = today - _HISTORY_RETENTION
    market_to_ids = {
        market: set(Security.objects.filter(market=market).values_list("pk", flat=True))
        for market in Market.ALL
    }

    logger.info("Backfilling the daily closes from %s.", since)
    stored_count = 0
    failures: list[tuple[str, date]] = []
    day = since
    while day < today:
        for market in Market.ALL:
            if History.objects.filter(
                security__market=market, frequency=Frequency.DAILY, date=day
            ).exists():
                continue

            try:
                id_to_quote = _fetch_daily_quotes(market, day)
            # Only a failed request is left for a rerun; a response in an unknown
            # format raises, because a rerun cannot fix it.
            except RequestException as e:
                logger.error("<%s> %s %s: %s", type(e).__name__, market, day, e)
                failures.append((market, day))
                continue
            finally:
                sleep(PAST_DATA_REQUEST_INTERVAL_SECONDS)

            stored_count += len(
                _store_daily_closes(day, id_to_quote, market_to_ids[market])
            )
        day += timedelta(days=1)
    logger.info(
        "Backfilled %d daily closes; %d requests failed.", stored_count, len(failures)
    )
    return failures


def backfill_securities_history(security_ids: set[str]) -> list[tuple[str, date]]:
    today = timezone.localdate()
    since = today - _HISTORY_RETENTION
    stored = set(
        History.objects.filter(
            security_id__in=security_ids, frequency=Frequency.DAILY, date__gte=since
        ).values_list("security_id", "date")
    )

    logger.info(
        "Backfilling the daily closes of %s from %s.", sorted(security_ids), since
    )
    stored_count = 0
    failures: list[tuple[str, date]] = []
    day = since
    while day < today:
        missing_ids = {
            security_id
            for security_id in security_ids
            if (security_id, day) not in stored
        }

        # Either market may quote a security on a date, such as one that moved from
        # the OTC market to the listed market.
        for market in Market.ALL:
            if not missing_ids:
                break

            try:
                id_to_quote = _fetch_daily_quotes(market, day)
            # Left for a rerun, as in backfill_all_securities_history.
            except RequestException as e:
                logger.error("<%s> %s %s: %s", type(e).__name__, market, day, e)
                failures.append((market, day))
                continue
            finally:
                sleep(PAST_DATA_REQUEST_INTERVAL_SECONDS)

            stored_ids = _store_daily_closes(day, id_to_quote, missing_ids)
            stored_count += len(stored_ids)
            missing_ids -= stored_ids
        day += timedelta(days=1)
    logger.info(
        "Backfilled %d daily closes; %d requests failed.", stored_count, len(failures)
    )
    return failures


def _store_daily_closes(
    day: date, id_to_quote: dict[str, _DailyQuote], security_ids: set[str]
) -> set[str]:
    stored_ids = security_ids & id_to_quote.keys()
    History.objects.bulk_create(
        [
            History(
                security_id=security_id,
                frequency=Frequency.DAILY,
                date=day,
                quantity=id_to_quote[security_id].quantity,
                close_price=id_to_quote[security_id].close_price,
            )
            for security_id in stored_ids
        ],
        ignore_conflicts=True,
    )
    return stored_ids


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

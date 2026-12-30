import logging
from datetime import datetime, time, timedelta
from datetime import timezone as stdlib_timezone
from time import sleep

import requests
from django.utils import timezone
from requests import RequestException

from main.market import Market, ThirdPartyApi
from main.market.models import MaterialFact, Security
from main.market.services.exchange_api import parse_roc_date

logger = logging.getLogger(__name__)

_MATERIAL_FACT_RETENTION = timedelta(days=30)
_TAIWAN_TIMEZONE = stdlib_timezone(timedelta(hours=8))
_FETCH_ATTEMPTS = 3
_FETCH_RETRY_INTERVAL_SECONDS = 60


def update_material_facts() -> None:
    logger.info("Start fetching material facts.")
    for market in Market.ALL:
        try:
            stored_count = _store_material_facts(market, _fetch_rows(market))
        except Exception:
            logger.exception("Failed to update the material facts of %s.", market)
        else:
            logger.info("Stored %d material facts of %s.", stored_count, market)

    deleted_count, _ = MaterialFact.objects.filter(
        date_time__lt=timezone.now() - _MATERIAL_FACT_RETENTION
    ).delete()
    logger.info("Deleted %d expired material facts.", deleted_count)


def _fetch_rows(market: str) -> list[dict[str, str]]:
    for _ in range(_FETCH_ATTEMPTS - 1):
        try:
            return _request_rows(market)
        except RequestException as e:
            logger.warning("Failed to fetch the material facts of %s: %r", market, e)
            sleep(_FETCH_RETRY_INTERVAL_SECONDS)
    return _request_rows(market)


def _request_rows(market: str) -> list[dict[str, str]]:
    response = requests.get(ThirdPartyApi.material_fact[market], timeout=10)
    response.raise_for_status()
    return response.json()


def _store_material_facts(market: str, rows: list[dict[str, str]]) -> int:
    id_key = "公司代號" if market == Market.TSE else "SecuritiesCompanyCode"
    # The TWSE key really ends with a space; the TPEx key does not.
    title_key = "主旨 " if market == Market.TSE else "主旨"
    known_ids = set(
        Security.objects.filter(
            pk__in={row.get(id_key) for row in rows} - {None}
        ).values_list("pk", flat=True)
    )
    key_to_fact: dict[tuple[str, datetime], MaterialFact] = {}
    for row in rows:
        if (security_id := row.get(id_key)) is None:
            logger.error("Skipped a material fact without %s: %s", id_key, row)
            continue
        if security_id not in known_ids:
            logger.info("Skipped a material fact of %s: not a security.", security_id)
            continue

        try:
            fact = MaterialFact(
                security_id=security_id,
                date_time=datetime.combine(
                    parse_roc_date(row["發言日期"]),
                    time(
                        int(row["發言時間"][-6:-4] or 0),
                        int(row["發言時間"][-4:-2] or 0),
                        int(row["發言時間"][-2:] or 0),
                    ),
                    tzinfo=_TAIWAN_TIMEZONE,
                ),
                title=row[title_key],
                description=row["說明"],
            )
        except (KeyError, ValueError) as e:
            logger.error(
                "Skipped a material fact <%s>: %s %s", type(e).__name__, e, row
            )
            continue

        key = (security_id, fact.date_time)
        if key in key_to_fact:
            logger.warning(
                "Two material facts of %s at %s; kept the later one in the data.",
                security_id,
                fact.date_time,
            )
        key_to_fact[key] = fact

    MaterialFact.objects.bulk_create(
        key_to_fact.values(),
        update_conflicts=True,
        update_fields=["title", "description"],
        unique_fields=["security_id", "date_time"],
    )
    return len(key_to_fact)

import codecs
import logging
import re
from collections import defaultdict
from collections.abc import Iterable, Iterator
from datetime import date, datetime, timedelta
from time import sleep
from typing import NamedTuple

import requests
from django.db import transaction
from django.utils import timezone
from lxml import etree
from pyquery import PyQuery
from requests import RequestException

from main.core.data_change import append_data_change_log
from main.core.models import DataChangeLog
from main.market import Market, SecurityType, ThirdPartyApi
from main.market.models import Security
from main.market.services.exchange_api import BUSINESS_REQUEST_INTERVAL_SECONDS
from main.trade_record.models import TradeRecord

logger = logging.getLogger(__name__)

_SECURITY_LIST_CHUNK_BYTES = 64 * 1024
_LISTING_DATE_CELL_INDEX = 2
# The 有價證券別 that MOPS has the business of. Seen on 2026-12-30: it had one for every
# security of these, and none for the others, such as ETF and 特別股.
_CATEGORIES_WITH_BUSINESS = ("股票", "創新板", "臺灣存託憑證(TDR)")


class _Listing(NamedTuple):
    security_id: str
    name: str
    category: str
    listing_date: date
    market: str


def update_securities() -> None:
    logger.info("Start updating securities.")
    id_to_listings: dict[str, list[_Listing]] = defaultdict(list)
    for market in Market.ALL:
        listings = _fetch_security_list(market)
        if not listings:
            # Going on would mark every security of the market delisted.
            raise ValueError(f"The {market} list has no securities.")

        for listing in listings:
            id_to_listings[listing.security_id].append(listing)

    tomorrow = timezone.localdate() + timedelta(days=1)
    to_update: list[Security] = []
    renamed_ids: list[str] = []
    for security in Security.objects.only("name", "market", "is_delisted"):
        listings = id_to_listings.pop(security.pk, [])
        due_listing = _get_due_listing(listings, tomorrow)
        name = (due_listing or listings[0]).name if listings else security.name
        market = due_listing.market if due_listing else security.market
        is_delisted = not listings
        if (name, market, is_delisted) == (
            security.name,
            security.market,
            security.is_delisted,
        ):
            continue

        if name != security.name:
            renamed_ids.append(security.pk)
        security.name, security.market, security.is_delisted = (
            name,
            market,
            is_delisted,
        )
        to_update.append(security)

    to_create: list[Security] = []
    for security_id, listings in id_to_listings.items():
        due_listing = _get_due_listing(listings, tomorrow)
        if due_listing is None:
            continue

        security_type = SecurityType.classify(due_listing.category, security_id)
        if security_type is None:
            logger.error(
                "%s has the category %s, which SecurityType does not cover. Add it, "
                "then run backfill_security_types.",
                security_id,
                due_listing.category,
            )
        to_create.append(
            Security(
                pk=security_id,
                name=due_listing.name,
                market=due_listing.market,
                security_type=security_type,
                business=_fetch_business(security_id, due_listing.category),
            )
        )
        sleep(BUSINESS_REQUEST_INTERVAL_SECONDS)

    with transaction.atomic():
        Security.objects.bulk_create(to_create)
        Security.objects.bulk_update(
            to_update, ["name", "market", "is_delisted"], batch_size=500
        )

        # The frontend keeps each trade record with its security's name, so it
        # downloads the renamed securities' records again on its next sync.
        for record in TradeRecord.objects.filter(
            security_id__in=renamed_ids
        ).select_related("owner"):
            append_data_change_log(
                user=record.owner,
                subject=DataChangeLog.Subject.TRADE_RECORD,
                subject_id=record.pk,
                operation=DataChangeLog.Operation.UPSERT,
            )
    logger.info(
        "Securities updated. Added: %s. Changed: %s. Renamed: %s.",
        [security.pk for security in to_create],
        [security.pk for security in to_update],
        renamed_ids,
    )


def backfill_security_types() -> int:
    unclassified_ids = set(
        Security.objects.filter(security_type__isnull=True).values_list("pk", flat=True)
    )
    id_to_security_type: dict[str, str] = {}
    for market in Market.ALL:
        for listing in _fetch_security_list(market):
            if listing.security_id in unclassified_ids and (
                security_type := SecurityType.classify(
                    listing.category, listing.security_id
                )
            ):
                id_to_security_type[listing.security_id] = security_type

    to_update = [
        Security(pk=security_id, security_type=security_type)
        for security_id, security_type in id_to_security_type.items()
    ]
    Security.objects.bulk_update(to_update, ["security_type"], batch_size=500)
    return len(to_update)


def _get_due_listing(listings: list[_Listing], tomorrow: date) -> _Listing | None:
    due_listings = [listing for listing in listings if listing.listing_date <= tomorrow]
    return max(due_listings, key=lambda listing: listing.listing_date, default=None)


def _fetch_security_list(market: str) -> list[_Listing]:
    with requests.get(
        ThirdPartyApi.security_list[market], timeout=60, stream=True
    ) as response:
        response.raise_for_status()
        return _parse_security_list(
            response.iter_content(chunk_size=_SECURITY_LIST_CHUNK_BYTES), market
        )


def _parse_security_list(chunks: Iterable[bytes], market: str) -> list[_Listing]:
    """
    TWSE's ISIN list groups securities by 有價證券別, and a row with a single cell
    names the group below it. A security's row holds its code and its name, separated
    by a full-width space, its ISIN code, its listing date, such as 2026/12/15, and
    more. The listed list also holds the 創新板 stocks, whose 市場別 is 上市臺灣創新板.

    The list is parsed as it downloads, and each row is dropped once read, because the
    listed list is about 10 MB of HTML, too large to build whole as a DOM tree on the
    prod host ("Prod 的主機" in docs/specs/architecture/deployment.md).
    """
    result = []
    category = ""
    for cells in _iter_rows(chunks):
        if len(cells) == 1:
            category = cells[0].strip()
        elif (
            len(cells) > _LISTING_DATE_CELL_INDEX
            and category
            and not category.endswith("權證")
        ):
            security_id, _, name = cells[0].partition("\u3000")
            if security_id.strip():
                result.append(
                    _Listing(
                        security_id=security_id.strip(),
                        name=name.strip(),
                        category=category,
                        listing_date=datetime.strptime(
                            cells[_LISTING_DATE_CELL_INDEX].strip(), "%Y/%m/%d"
                        ).date(),
                        market=market,
                    )
                )
    return result


def _iter_rows(chunks: Iterable[bytes]) -> Iterator[list[str]]:
    decoder = codecs.getincrementaldecoder("ms950")()
    parser = etree.HTMLPullParser(events=("end",), tag="tr")
    for chunk in chunks:
        parser.feed(decoder.decode(chunk))
        yield from _read_rows(parser)
    parser.feed(decoder.decode(b"", final=True))
    parser.close()
    yield from _read_rows(parser)


def _read_rows(parser: etree.HTMLPullParser) -> Iterator[list[str]]:
    for _, row in parser.read_events():
        cells = ["".join(cell.itertext()) for cell in row.iter("td")]
        # Drop the row and the rows before it, so the tree never holds a row once it
        # is read.
        row.clear(keep_tail=True)
        while (previous := row.getprevious()) is not None:
            row.getparent().remove(previous)
        yield cells


def _fetch_business(security_id: str, category: str) -> str:
    try:
        response = requests.post(
            ThirdPartyApi.company_business,
            data={
                "co_id": security_id,
                "queryName": "co_id",
                "inpuType": "co_id",
                "TYPEK": "all",
                "encodeURIComponent": 1,
                "firstin": True,
                "step": 1,
                "off": 1,
            },
            timeout=8,
        )
        response.raise_for_status()
    except RequestException as e:
        logger.error("Failed to fetch the business of %s: %s", security_id, e)
        # The security is still added, with no business (STOCK-R11).
        return ""

    cell_text = (
        PyQuery(response.text)("tr")
        .filter(lambda _, this: PyQuery(this)("th").text() == "主要經營業務")("td")
        .text()
    )
    business = re.sub(r"\s+", "", str(cell_text))
    if not business and category in _CATEGORIES_WITH_BUSINESS:
        logger.error("MOPS answered without the business of %s", security_id)
    return business

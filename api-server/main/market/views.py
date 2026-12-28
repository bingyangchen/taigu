from http import HTTPStatus

from django.db.models import Case, Q, Value, When
from django.db.models.functions import Length
from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET

from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit
from main.market import Frequency, Market
from main.market.cache import IntradayPrices, IntradayPricesCacheManager
from main.market.models import (
    History,
    MarketIndexHistory,
    MarketIndexPerMinute,
    Security,
    StockPricePerMinute,
)
from main.market.services.market_index_history import (
    get_last_market_index_history_revision,
)
from main.market.services.viewed_securities import record_viewed_securities

_MAX_SEARCH_RESULTS = 30


@require_GET
@require_login
@rate_limit(rate=2)
def market_index(request: HttpRequest) -> JsonResponse:
    result: dict = {"dates": {}}
    for market_id in (Market.TSE, Market.OTC):
        if (cache_result := IntradayPricesCacheManager.get(market_id)) is not None:
            data: dict = cache_result.model_dump()["data"]
        else:
            data = {
                row["number"]: {
                    "date": row["date"],
                    "price": row["price"],
                    "fluct_price": row["fluct_price"],
                }
                for row in MarketIndexPerMinute.objects.filter(market=market_id).values(
                    "number", "date", "price", "fluct_price"
                )
            }
            IntradayPricesCacheManager.set(
                market_id, IntradayPrices.model_validate({"data": data}), 300
            )
        data = dict(sorted(data.items(), key=lambda item: item[0], reverse=True))
        result[market_id] = {k: v["price"] for k, v in data.items()}
        result[market_id]["yesterday_price"] = 0
        result[market_id]["last_fluct_price"] = 0
        result["dates"][market_id] = None
        if last := (next(iter(data.values())) if data else None):
            result["dates"][market_id] = last["date"]
            result[market_id]["yesterday_price"] = last["price"] - last["fluct_price"]
            result[market_id]["last_fluct_price"] = last["fluct_price"]
    return JsonResponse(result)


@require_GET
@require_login
@rate_limit(rate=3)
def current_stock_info(request: HttpRequest) -> JsonResponse:
    sids = [sid for sid in request.GET.get("sids", "").strip(",").split(",") if sid]
    sid_to_security = Security.objects.in_bulk(sids)
    record_viewed_securities(
        request.user.pk,
        (
            sid
            for sid in dict.fromkeys(sids)
            if sid in sid_to_security and not sid_to_security[sid].is_delisted
        ),
    )
    return JsonResponse(
        {
            sid: {
                **_serialize_quote(security),
                "date": security.quote_date,
                "security_type": security.security_type,
            }
            for sid, security in sid_to_security.items()
        }
    )


def _serialize_quote(security: Security) -> dict:
    # A security without a quote yet has 0 here; the frontend reads a price of 0
    # as no price (FAV-R10).
    return {
        "sid": security.pk,
        "name": security.name,
        "quantity": security.quantity or 0,
        "close": security.price or 0,
        "fluct_price": security.fluct_price or 0,
        "is_delisted": security.is_delisted,
    }


@require_GET
@require_login
# The market index page asks for both markets at once; the capacity lets two tabs do so.
@rate_limit(rate=2, capacity=4)
def market_index_historical_prices(request: HttpRequest) -> JsonResponse:
    market = request.GET.get("market")
    if not market:
        return JsonResponse({"error": "Missing market"}, status=HTTPStatus.BAD_REQUEST)
    if market not in Market.ALL:
        return JsonResponse({"error": "Invalid market"}, status=HTTPStatus.BAD_REQUEST)

    try:
        since_revision = int(request.GET.get("since_revision", 0))
    except ValueError:
        return JsonResponse(
            {"error": "Invalid since_revision"}, status=HTTPStatus.BAD_REQUEST
        )

    # Read before the closes, so a write committed in between is sent again
    # next time instead of being skipped.
    last_revision = get_last_market_index_history_revision()
    rows = MarketIndexHistory.objects.filter(
        market=market, revision__gt=since_revision
    ).order_by("date")
    return JsonResponse(
        {
            "data": [{"date": row.date, "price": row.close_price} for row in rows],
            "last_revision": last_revision,
        }
    )


@require_GET
@require_login
@rate_limit(rate=3)
def intraday_prices(request: HttpRequest) -> JsonResponse:
    if not (sid := request.GET.get("sid")):
        return JsonResponse({"error": "Missing sid"}, status=HTTPStatus.BAD_REQUEST)

    if not Security.objects.filter(pk=sid).exists():
        return JsonResponse(
            {"error": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    if (cache_result := IntradayPricesCacheManager.get(sid)) is not None:
        data: dict = cache_result.model_dump()["data"]
    else:
        data = {
            row["number"]: {
                "date": row["date"],
                "price": row["price"],
                "fluct_price": row["fluct_price"],
            }
            for row in StockPricePerMinute.objects.filter(security_id=sid).values(
                "number", "date", "price", "fluct_price"
            )
        }
        IntradayPricesCacheManager.set(
            sid, IntradayPrices.model_validate({"data": data}), 300
        )

    sorted_data = dict(sorted(data.items(), key=lambda item: item[0], reverse=True))
    result: dict = {
        "date": None,
        "yesterday_price": 0,
        "last_fluct_price": 0,
        **{str(number): point["price"] for number, point in sorted_data.items()},
    }
    if last := (next(iter(sorted_data.values())) if sorted_data else None):
        result["date"] = last["date"]
        result["yesterday_price"] = last["price"] - last["fluct_price"]
        result["last_fluct_price"] = last["fluct_price"]
    return JsonResponse(result)


@require_GET
@require_login
@rate_limit(rate=3)
def historical_prices(request: HttpRequest) -> JsonResponse:
    if not (sid := request.GET.get("sid")):
        return JsonResponse({"error": "Missing sid"}, status=HTTPStatus.BAD_REQUEST)

    if not Security.objects.filter(pk=sid).exists():
        return JsonResponse(
            {"error": "Unknown Stock ID"}, status=HTTPStatus.BAD_REQUEST
        )

    result = {"data": []}
    for h in History.objects.filter(
        security_id=sid, frequency=request.GET.get("frequency", Frequency.DAILY)
    ):
        result["data"].append({"date": h.date, "price": h.close_price})
    return JsonResponse(result)


@require_GET
@require_login
@rate_limit(rate=3)
def search(request: HttpRequest) -> JsonResponse:
    result = {"data": []}
    if keyword := request.GET.get("keyword"):
        # The order is MKT-R16's, which also gives the reason for the name's length.
        matches = (
            Security.objects.filter(
                Q(pk__icontains=keyword) | Q(name__icontains=keyword)
            )
            .annotate(
                match_group=Case(
                    When(pk__istartswith=keyword, then=Value(1)),
                    When(name__istartswith=keyword, then=Value(2)),
                    default=Value(3),
                )
            )
            .order_by(
                "match_group", Case(When(match_group=2, then=Length("name"))), "pk"
            )
        )
        result["data"] = [
            _serialize_quote(security) for security in matches[:_MAX_SEARCH_RESULTS]
        ]
    return JsonResponse(result)


@require_GET
@require_login
@rate_limit(rate=2)
def company_names(request: HttpRequest) -> JsonResponse:
    sids = [sid for sid in request.GET.get("sids", "").strip(",").split(",") if sid]
    result = dict.fromkeys(sids, None)
    for security in Security.objects.filter(pk__in=sids):
        result[security.pk] = security.name
    return JsonResponse(result)

import json
import logging
from http import HTTPStatus

from django.http import HttpRequest, HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods, require_POST

from main.billing.models import BillingInterval, Plan, SubscriptionPayment
from main.billing.services.ecpay import (
    EcpayApiError,
    get_ecpay_checkout_result_url,
    get_ecpay_config,
    log_ecpay_error,
    parse_aio_payment_result,
    verify_check_mac_value,
)
from main.billing.services.entitlements import serialize_entitlements
from main.billing.services.subscription import (
    STANDARD_PRICES,
    SubscriptionNotRenewingError,
    SubscriptionPaymentNotChargeableError,
    create_subscription_checkout,
    get_last_checkout_status,
    process_period_payment_callback,
    record_payment_result,
    stop_auto_renewal,
)
from main.core.decorators.api_version import skip_api_version_check
from main.core.decorators.auth import require_login
from main.core.decorators.rate_limit import rate_limit

logger = logging.getLogger(__name__)


@require_http_methods(["GET", "POST"])
@require_login
def handle_subscription(request: HttpRequest) -> JsonResponse:
    if request.method == "GET":
        return _get_subscription(request)
    return _start_subscription(request)


@rate_limit(rate=3)
def _get_subscription(request: HttpRequest) -> JsonResponse:
    user = request.user
    return JsonResponse(
        {
            "subscription": serialize_entitlements(user),
            "prices": STANDARD_PRICES,
            "last_checkout_status": get_last_checkout_status(user),
        }
    )


@rate_limit(rate=1 / (10 * 60), capacity=10)
def _start_subscription(request: HttpRequest) -> JsonResponse:
    payload = json.loads(request.body or "{}")
    plan = payload.get("plan")
    if plan != Plan.STANDARD:
        return JsonResponse(
            {"message": "Unsupported subscription plan"}, status=HTTPStatus.BAD_REQUEST
        )
    interval = payload.get("billing_interval", BillingInterval.MONTH)
    try:
        checkout = create_subscription_checkout(user=request.user, interval=interval)
    except (SubscriptionPaymentNotChargeableError, ValueError) as error:
        return JsonResponse({"message": str(error)}, status=HTTPStatus.BAD_REQUEST)
    return JsonResponse(checkout)


@require_POST
@require_login
@rate_limit(rate=0.5)
def cancel_subscription(request: HttpRequest) -> JsonResponse:
    try:
        stop_auto_renewal(request.user)
    except SubscriptionNotRenewingError as error:
        return JsonResponse({"message": str(error)}, status=HTTPStatus.BAD_REQUEST)
    except EcpayApiError as error:
        log_ecpay_error(logger, error, "Failed to stop ECPay auto-renewal")
        return JsonResponse(
            {"message": "綠界暫時無法處理，請稍後再試。"}, status=HTTPStatus.BAD_GATEWAY
        )
    return JsonResponse({"subscription": serialize_entitlements(request.user)})


@skip_api_version_check
@csrf_exempt
@require_POST
def ecpay_return(request: HttpRequest) -> HttpResponse:
    # Ref: https://developers.ecpay.com.tw/2878/
    config = get_ecpay_config()
    try:
        result = parse_aio_payment_result(request.POST.dict(), config)
    except Exception:
        # Anyone can cause this error and those of the two callbacks below. They still
        # are errors, because the backend may be rejecting real payments.
        logger.exception("Invalid ECPay ReturnURL payload")
        return HttpResponse("1|OK", content_type="text/plain")

    try:
        record_payment_result(result, expected_merchant_id=config.merchant_id)
    except SubscriptionPayment.DoesNotExist:
        logger.exception("Unknown ECPay MerchantTradeNo: %s", result.merchant_trade_no)
        return HttpResponse("1|OK", content_type="text/plain")
    except Exception:
        # ECPay sends the callback again within the day (BILL-R14).
        logger.exception("Failed to process ECPay ReturnURL")
        return HttpResponse("0|ERROR", content_type="text/plain")
    return HttpResponse("1|OK", content_type="text/plain")


@skip_api_version_check
@csrf_exempt
@require_POST
def ecpay_order_result(request: HttpRequest) -> HttpResponse:
    """
    ECPay has the browser post the payment result here (BILL-R19). It takes ECPay's
    cross-site post, so it cannot check a CSRF token: it acts only on what the
    CheckMacValue signs, never on the browser's login, and always sends the browser
    to the same plan page.
    """
    config = get_ecpay_config()
    try:
        record_payment_result(
            parse_aio_payment_result(request.POST.dict(), config),
            expected_merchant_id=config.merchant_id,
        )
    except Exception:
        logger.exception("Failed to process ECPay OrderResultURL")
    response = HttpResponse(status=HTTPStatus.SEE_OTHER)
    response["Location"] = get_ecpay_checkout_result_url()
    return response


@skip_api_version_check
@csrf_exempt
@require_POST
def ecpay_period_return(request: HttpRequest) -> HttpResponse:
    # Ref: https://developers.ecpay.com.tw/5631/
    try:
        data = request.POST.dict()
        config = get_ecpay_config()
        if not verify_check_mac_value(data, config.hash_key, config.hash_iv):
            raise ValueError("Invalid CheckMacValue")
        process_period_payment_callback(data, expected_merchant_id=config.merchant_id)
    except Exception:
        logger.exception("Failed to process ECPay PeriodReturnURL")
        return HttpResponse("0|ERROR", content_type="text/plain")
    return HttpResponse("1|OK", content_type="text/plain")

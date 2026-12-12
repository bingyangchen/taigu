from main.billing.services.ecpay import EcpayConfig

# ECPay's public test merchant in its stage environment.
STAGE_ECPAY_CONFIG = EcpayConfig(
    merchant_id="3002607",
    hash_key="pwFHCqoQZGmho4w6",
    hash_iv="EkRm7iFT261dpevs",
    aio_base_url="https://payment-stage.ecpay.com.tw",
)

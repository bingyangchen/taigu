"""
A fixed set of user data for the dev test account, large enough that every screen
has something to show and every infinite-scroll list loads more than once.
"""

import math
import random
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import Max

from main.account.models import User
from main.cash_dividend.models import CashDividendRecord
from main.core.data_change import append_data_change_log
from main.core.models import DataChangeLog
from main.favorite.models import Favorite
from main.handling_fee.models import HandlingFeeDiscountRecord
from main.market import Frequency, SecurityType
from main.market.models import History, Security
from main.stock_memo.models import StockMemo
from main.trade_plan.models import TradePlan
from main.trade_record.models import TradeRecord


@dataclass(frozen=True)
class _Position:
    security_id: str
    trade_count: int
    ex_dividend_months: tuple[int, ...]
    cash_dividend_per_share: Decimal

    # A closed position is sold off in its last trade.
    is_closed: bool = False


_POSITIONS = (
    _Position("2330", 18, (3, 6, 9, 12), Decimal(5)),
    _Position("2317", 12, (7,), Decimal("5.8")),
    _Position("2454", 12, (1, 7), Decimal(27)),
    _Position("0050", 16, (1, 7), Decimal("0.5")),
    _Position("0056", 12, (1, 4, 7, 10), Decimal("0.8")),
    _Position("00878", 14, (2, 5, 8, 11), Decimal("0.4")),
    _Position("2412", 8, (7,), Decimal("4.7")),
    _Position("2881", 10, (7,), Decimal("3.5")),
    _Position("2882", 10, (7,), Decimal(3)),
    _Position("2886", 10, (8,), Decimal("1.6")),
    _Position("1301", 6, (7,), Decimal("0.4"), is_closed=True),
    _Position("2603", 8, (7,), Decimal(10), is_closed=True),
    _Position("3008", 6, (7,), Decimal(60)),
    _Position("2308", 8, (7,), Decimal(7)),
    _Position("006208", 10, (7, 11), Decimal(2), is_closed=True),
)
_WATCHED_ONLY_SECURITY_IDS = ("2357", "2382", "3711", "2891", "00919")
_SECURITY_ID_TO_MEMO = {
    "2330": "示範資料：長期持有，季配息再投入。",
    "2454": "示範資料：股價波動大，只買零股。",
    "0050": "示範資料：每月定期定額。",
    "00878": "示範資料：領息用，不賣。",
    "2603": "示範資料：運價回落，已出清。",
    "3008": "示範資料：觀察新機出貨量再加碼。",
    "2357": "示範資料：等回檔再進場。",
    "00919": "示範資料：與 00878 比較殖利率。",
}
_ALL_SECURITY_IDS = (
    *(position.security_id for position in _POSITIONS),
    *_WATCHED_ONLY_SECURITY_IDS,
)
_HANDLING_FEE_DISCOUNT_MEMO = "示範資料：手續費退款"
_TRADE_PLAN_COUNT = 70
_BOARD_LOT_SHARES = 1000
_SELL_PROBABILITY = 0.35
_SELL_PLAN_PROBABILITY = 0.4

# The rates of `calculateTrialFee` in frontend/src/utils/recordEditor.ts, as integer
# numerators, so the fees match what the trade editor fills in.
_HANDLING_FEE_RATE_NUMERATOR = 1425
_HANDLING_FEE_RATE_DENOMINATOR = 1_000_000
_TAX_RATE_DENOMINATOR = 10_000
_SECURITY_TYPE_TO_SELL_TAX_RATE_NUMERATOR = {
    SecurityType.STOCK: 30,
    SecurityType.ETF: 10,
}

# A 2.8 折 broker refunds the other 72% of each trading day's handling fees.
_HANDLING_FEE_REFUND_PERCENT = 72

# The exchange's tick sizes, each for the prices below its limit.
_ETF_PRICE_LIMITS_AND_TICKS = ((50, Decimal("0.01")), (math.inf, Decimal("0.05")))
_STOCK_PRICE_LIMITS_AND_TICKS = (
    (10, Decimal("0.01")),
    (50, Decimal("0.05")),
    (100, Decimal("0.1")),
    (500, Decimal("0.5")),
    (1000, Decimal(1)),
    (math.inf, Decimal(5)),
)

# Trades fall within this many days up to the latest daily close.
_TRADING_SPAN = timedelta(days=365)

# Dividends are paid on the first trading day at least this long after the ex-date.
_DIVIDEND_PAYMENT_DELAY = timedelta(days=28)

# A fixed seed, so every run writes the same data from the same market history.
_RANDOM_SEED = 20261206


class MissingMarketDataError(Exception):
    pass


@dataclass(frozen=True)
class _MarketData:
    security_id_to_security_type: dict[str, str]
    security_id_to_date_to_close: dict[str, dict[date, float]]

    # The trading days on which every traded security has a daily close, oldest first.
    trading_days: list[date]


@dataclass(frozen=True)
class _Trade:
    security_id: str
    deal_date: date
    price: float

    # Negative for a sale.
    quantity: int

    handling_fee: int
    tax: int


def seed_dev_test_account_data(user: User) -> None:
    """
    Replaces the account's data with the fixed set. Raises `MissingMarketDataError`,
    before anything changes, when a security or its daily closes are missing.
    """
    market_data = _load_market_data()
    random_generator = random.Random(_RANDOM_SEED)  # noqa: S311
    trades = _make_trades(random_generator, market_data)
    with transaction.atomic():
        clear_dev_test_account_data(user)
        _create_trade_records(user, trades)
        CashDividendRecord.objects.bulk_create(
            _make_cash_dividend_records(user, trades, market_data)
        )
        HandlingFeeDiscountRecord.objects.bulk_create(
            _make_handling_fee_discount_records(user, trades)
        )
        TradePlan.objects.bulk_create(
            _make_trade_plans(random_generator, user, trades, market_data)
        )
        Favorite.objects.bulk_create(
            Favorite(owner=user, security_id=security_id)
            for security_id in _ALL_SECURITY_IDS
        )
        StockMemo.objects.bulk_create(
            StockMemo(owner=user, security_id=security_id, note=note)
            for security_id, note in _SECURITY_ID_TO_MEMO.items()
        )


def clear_dev_test_account_data(user: User) -> None:
    """
    Deletes all of the account's user data, but keeps the account and its billing.
    Its issue reports stay too: they are feedback for the developers, which no
    screen of the account shows.
    Each deleted trade record gets a change log, so an open client drops it at its
    next sync.
    """
    with transaction.atomic():
        trade_record_ids = list(user.trade_records.values_list("pk", flat=True))
        user.trade_records.all().delete()
        for trade_record_id in trade_record_ids:
            append_data_change_log(
                user=user,
                subject=DataChangeLog.Subject.TRADE_RECORD,
                subject_id=trade_record_id,
                operation=DataChangeLog.Operation.DELETE,
            )
        user.cash_dividend_records.all().delete()
        user.handling_fee_discount_records.all().delete()
        user.trade_plans.all().delete()
        user.favorites.all().delete()
        user.stock_memos.all().delete()


def _load_market_data() -> _MarketData:
    security_id_to_security_type = dict(
        Security.objects.filter(pk__in=_ALL_SECURITY_IDS).values_list(
            "pk", "security_type"
        )
    )
    if missing := [
        security_id
        for security_id in _ALL_SECURITY_IDS
        if security_id_to_security_type.get(security_id) is None
    ]:
        raise MissingMarketDataError(
            f"No security or security type for {', '.join(missing)}."
        )

    daily_history = History.objects.filter(
        security_id__in=_ALL_SECURITY_IDS, frequency=Frequency.DAILY
    )
    latest_date = daily_history.aggregate(latest_date=Max("date"))["latest_date"]
    if latest_date is None:
        raise MissingMarketDataError("No daily closes for any of the companies.")

    security_id_to_date_to_close: dict[str, dict[date, float]] = defaultdict(dict)
    for security_id, history_date, close_price in daily_history.filter(
        date__gt=latest_date - _TRADING_SPAN
    ).values_list("security_id", "date", "close_price"):
        security_id_to_date_to_close[security_id][history_date] = close_price
    if missing := [
        security_id
        for security_id in _ALL_SECURITY_IDS
        if security_id not in security_id_to_date_to_close
    ]:
        raise MissingMarketDataError(
            f"No daily closes since {latest_date - _TRADING_SPAN} for "
            f"{', '.join(missing)}."
        )

    trading_days = sorted(
        set.intersection(
            *(
                set(security_id_to_date_to_close[position.security_id])
                for position in _POSITIONS
            )
        )
    )
    most_trades = max(position.trade_count for position in _POSITIONS)
    if len(trading_days) < most_trades:
        raise MissingMarketDataError(
            f"Only {len(trading_days)} days have a daily close for every traded "
            f"security; at least {most_trades} are needed."
        )
    return _MarketData(
        security_id_to_security_type=security_id_to_security_type,
        security_id_to_date_to_close=security_id_to_date_to_close,
        trading_days=trading_days,
    )


def _make_trades(
    random_generator: random.Random, market_data: _MarketData
) -> list[_Trade]:
    trades: list[_Trade] = []
    for position in _POSITIONS:
        deal_dates = sorted(
            random_generator.sample(market_data.trading_days, position.trade_count)
        )
        held = 0
        for index, deal_date in enumerate(deal_dates):
            price = market_data.security_id_to_date_to_close[position.security_id][
                deal_date
            ]
            is_last = index == len(deal_dates) - 1
            if is_last and position.is_closed:
                quantity = -held
            else:
                quantity = _pick_quantity(random_generator, price)

                # A sale takes at most half of the holding, so only the last trade of
                # a closed position sells everything.
                most_sold = held // 2
                if most_sold > 0 and random_generator.random() < _SELL_PROBABILITY:
                    quantity = -min(quantity, most_sold)
            held += quantity
            trades.append(
                _make_trade(
                    position.security_id,
                    deal_date,
                    price,
                    quantity,
                    market_data.security_id_to_security_type[position.security_id],
                )
            )
    return trades


def _pick_quantity(random_generator: random.Random, price: float) -> int:
    """
    Whole board lots when a random budget buys at least half a lot, and odd lots
    otherwise, so expensive stocks such as 2330 trade in odd lots.
    """
    budget = random_generator.randrange(20_000, 300_001, 1_000)
    board_lots = round(budget / (price * _BOARD_LOT_SHARES))
    if board_lots >= 1:
        return board_lots * _BOARD_LOT_SHARES
    return max(1, round(budget / price))


def _make_trade(
    security_id: str, deal_date: date, price: float, quantity: int, security_type: str
) -> _Trade:
    amount = int(
        (Decimal(str(price)) * abs(quantity)).quantize(Decimal(1), ROUND_HALF_UP)
    )
    tax_rate_numerator = (
        _SECURITY_TYPE_TO_SELL_TAX_RATE_NUMERATOR[security_type] if quantity < 0 else 0
    )
    return _Trade(
        security_id=security_id,
        deal_date=deal_date,
        price=price,
        quantity=quantity,
        handling_fee=max(
            1, amount * _HANDLING_FEE_RATE_NUMERATOR // _HANDLING_FEE_RATE_DENOMINATOR
        ),
        tax=amount * tax_rate_numerator // _TAX_RATE_DENOMINATOR,
    )


def _create_trade_records(user: User, trades: list[_Trade]) -> None:
    records = TradeRecord.objects.bulk_create(
        TradeRecord(
            owner=user,
            security_id=trade.security_id,
            deal_time=trade.deal_date,
            deal_price=trade.price,
            deal_quantity=trade.quantity,
            handling_fee=trade.handling_fee + trade.tax,
        )
        for trade in sorted(trades, key=lambda trade: trade.deal_date)
    )
    for record in records:
        append_data_change_log(
            user=user,
            subject=DataChangeLog.Subject.TRADE_RECORD,
            subject_id=record.pk,
            operation=DataChangeLog.Operation.UPSERT,
        )


def _make_cash_dividend_records(
    user: User, trades: list[_Trade], market_data: _MarketData
) -> list[CashDividendRecord]:
    first_day, last_day = market_data.trading_days[0], market_data.trading_days[-1]
    records: list[CashDividendRecord] = []
    for position in _POSITIONS:
        for year in range(first_day.year, last_day.year + 1):
            for month in position.ex_dividend_months:
                ex_date = date(year, month, 15)
                payment_date = next(
                    (
                        day
                        for day in market_data.trading_days
                        if day >= ex_date + _DIVIDEND_PAYMENT_DELAY
                    ),
                    None,
                )
                if ex_date < first_day or payment_date is None:
                    continue
                held = sum(
                    trade.quantity
                    for trade in trades
                    if trade.security_id == position.security_id
                    and trade.deal_date < ex_date
                )
                if cash_dividend := int(held * position.cash_dividend_per_share):
                    records.append(
                        CashDividendRecord(
                            owner=user,
                            security_id=position.security_id,
                            deal_time=payment_date,
                            cash_dividend=cash_dividend,
                        )
                    )
    return records


def _make_handling_fee_discount_records(
    user: User, trades: list[_Trade]
) -> list[HandlingFeeDiscountRecord]:
    deal_date_to_handling_fee: dict[date, int] = defaultdict(int)
    for trade in trades:
        deal_date_to_handling_fee[trade.deal_date] += trade.handling_fee
    return [
        HandlingFeeDiscountRecord(
            owner=user, amount=amount, date=deal_date, memo=_HANDLING_FEE_DISCOUNT_MEMO
        )
        for deal_date, handling_fee in sorted(deal_date_to_handling_fee.items())
        if (amount := handling_fee * _HANDLING_FEE_REFUND_PERCENT // 100)
    ]


def _make_trade_plans(
    random_generator: random.Random,
    user: User,
    trades: list[_Trade],
    market_data: _MarketData,
) -> list[TradePlan]:
    security_id_to_held: dict[str, int] = defaultdict(int)
    for trade in trades:
        security_id_to_held[trade.security_id] += trade.quantity
    trade_plans: list[TradePlan] = []
    for _ in range(_TRADE_PLAN_COUNT):
        security_id = random_generator.choice(_ALL_SECURITY_IDS)
        date_to_close = market_data.security_id_to_date_to_close[security_id]
        latest_close = date_to_close[max(date_to_close)]
        quantity = _pick_quantity(random_generator, latest_close)
        held = security_id_to_held[security_id]
        if held > 0 and random_generator.random() < _SELL_PLAN_PROBABILITY:
            plan_type = "sell"
            target_price = latest_close * random_generator.uniform(1.05, 1.3)
            quantity = min(quantity, held)
        else:
            plan_type = "buy"
            target_price = latest_close * random_generator.uniform(0.75, 0.97)
        trade_plans.append(
            TradePlan(
                owner=user,
                security_id=security_id,
                plan_type=plan_type,
                target_price=_round_to_tick(
                    target_price, market_data.security_id_to_security_type[security_id]
                ),
                target_quantity=quantity,
            )
        )
    return trade_plans


def _round_to_tick(price: float, security_type: str) -> float:
    """Rounds to a price the exchange accepts, given its tick size at that price."""
    price_limits_and_ticks = (
        _ETF_PRICE_LIMITS_AND_TICKS
        if security_type == SecurityType.ETF
        else _STOCK_PRICE_LIMITS_AND_TICKS
    )
    tick = next(tick for limit, tick in price_limits_and_ticks if price < limit)
    tick_count = (Decimal(str(price)) / tick).to_integral_value(ROUND_HALF_UP)
    return float(tick_count * tick)

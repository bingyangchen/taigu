import type {
  CashDividendRecord,
  InventoryLot,
  MarketSort,
  MarketSortKey,
  MarketTab,
  StockInfo,
  StockQuote,
  TradePlan,
  TradeRecord,
} from "../types";
import { addDays } from "./date";
import { calculateXirr } from "./xirr";

/**
 * A holding's market value (HOLD-R4), or null while the stock has no price. A stock
 * without shares, or with fewer than 0, is worth 0 whether it has a price or not.
 */
export const calculateMarketValue = (
  stockInfo: StockInfo | undefined,
  shares: number,
): number | null => {
  if (shares <= 0) return 0;
  const close = getClose(stockInfo);
  return close === null ? null : close * shares;
};

/** The market value of each holding. */
export const getSidMarketValueMap = (
  sidStockInfoMap: { [sid: string]: StockInfo },
  sidInventoryMap: { [sid: string]: InventoryLot[] },
  sidSharesMap: { [sid: string]: number },
): { [sid: string]: number | null } => {
  const result: { [sid: string]: number | null } = {};
  for (const sid of Object.keys(sidInventoryMap)) {
    result[sid] = calculateMarketValue(sidStockInfoMap[sid], sidSharesMap[sid]);
  }
  return result;
};

/**
 * The market value of the holdings that have a price (HOLD-R9), or null when there are
 * holdings and none of them has a price.
 */
export const getTotalMarketValue = (sidMarketValueMap: {
  [sid: string]: number | null;
}): number | null => {
  const marketValues = Object.values(sidMarketValueMap);
  const knownMarketValues = marketValues.filter((value) => value !== null);
  if (marketValues.length > 0 && knownMarketValues.length === 0) return null;
  return knownMarketValues.reduce((sum, value) => sum + value, 0);
};

export interface MarketStocksContext {
  tab: MarketTab;
  searchText: string;
  sort: MarketSort;
  sidInventoryMap: { [sid: string]: InventoryLot[] };
  sidSharesMap: { [sid: string]: number };
  favorites: string[];
  sidStockInfoMap: { [sid: string]: StockInfo | undefined };
  sidTradeRecordsMap: { [sid: string]: TradeRecord[] };
  cashDividendRecords: CashDividendRecord[];
}

export function getAllMarketSids(
  tab: MarketTab,
  sidInventoryMap: { [sid: string]: InventoryLot[] },
  favorites: string[],
): string[] {
  return tab === "holding" ? Object.keys(sidInventoryMap) : favorites;
}

export function getStockName(
  sid: string,
  sidStockInfoMap: MarketStocksContext["sidStockInfoMap"],
  sidTradeRecordsMap: MarketStocksContext["sidTradeRecordsMap"],
): string {
  return (
    sidStockInfoMap[sid]?.name ?? sidTradeRecordsMap[sid]?.[0]?.company_name ?? sid
  );
}

/** The stock's price, or null while it has none, where the market page shows "--". */
export function getClose(quote: StockQuote | undefined): number | null {
  return quote && quote.close > 0 ? quote.close : null;
}

export const DELISTED_TEXT = "已下市";

export function isDelisted(quote: StockQuote | undefined): boolean {
  return quote?.is_delisted ?? false;
}

export function getDailyDirection(quote: StockQuote | undefined): -1 | 0 | 1 {
  if (!quote || isDelisted(quote)) return 0;
  return Math.sign(quote.fluct_price) as -1 | 0 | 1;
}

/**
 * How far the plan's target price is from the stock's price, as a share of the price,
 * or null for a stock without a price or a delisted one (PLAN-R3).
 */
export function getPlanGap(
  plan: TradePlan,
  stockInfo: StockInfo | undefined,
): number | null {
  const close = getClose(stockInfo);
  if (close === null || isDelisted(stockInfo)) return null;
  return Math.abs(plan.target_price - close) / close;
}

/** The plans by their gap, smallest first, and then the plans without one (PLAN-R3). */
export function sortTradePlansByGap(
  plans: TradePlan[],
  sidStockInfoMap: { [sid: string]: StockInfo | undefined },
): TradePlan[] {
  const gaps = new Map(
    plans.map((plan) => [plan, getPlanGap(plan, sidStockInfoMap[plan.sid])]),
  );
  return [...plans].sort((left, right) => {
    const leftGap = gaps.get(left) ?? null;
    const rightGap = gaps.get(right) ?? null;
    if (leftGap === null || rightGap === null) {
      return Number(leftGap === null) - Number(rightGap === null);
    }
    return leftGap - rightGap;
  });
}

export function getStockXirr(
  sid: string,
  stockInfo: StockInfo | undefined,
  sidSharesMap: { [sid: string]: number },
  sidTradeRecordsMap: MarketStocksContext["sidTradeRecordsMap"],
  cashDividendRecords: CashDividendRecord[],
): number | null {
  const marketValue = calculateMarketValue(stockInfo, sidSharesMap[sid] ?? 0);
  return calculateXirr(
    sidTradeRecordsMap[sid] || [],
    [],
    cashDividendRecords.filter((record) => record.sid === sid),
    marketValue,
  );
}

/** The numbers the market page shows for one stock, each null where it shows "--". */
export interface MarketStockValues {
  sid: string;
  close: number | null;
  fluctPrice: number;
  isDelisted: boolean;

  /** The size of the day's change as a share of the previous close. */
  absoluteChangeRate: number | null;
  shares: number;
  marketValue: number | null;

  /** Only on the 持股 tab, the only one that shows it. */
  xirr: number | null;
  volume: number | null;
}

function makeMarketStockValues(
  sid: string,
  context: MarketStocksContext,
  includesXirr: boolean,
): MarketStockValues {
  const stockInfo = context.sidStockInfoMap[sid];
  const close = getClose(stockInfo);
  const fluctPrice = stockInfo?.fluct_price ?? 0;
  const delisted = isDelisted(stockInfo);
  const previousClose = close === null ? 0 : close - fluctPrice;
  const shares = context.sidSharesMap[sid] ?? 0;
  return {
    sid,
    close,
    fluctPrice,
    isDelisted: delisted,
    // Null puts a delisted stock last when sorted by the change (FAV-R8).
    absoluteChangeRate:
      delisted || previousClose === 0 ? null : Math.abs(fluctPrice / previousClose),
    shares,
    marketValue: calculateMarketValue(stockInfo, shares),
    xirr:
      includesXirr && context.tab === "holding"
        ? getStockXirr(
            sid,
            stockInfo,
            context.sidSharesMap,
            context.sidTradeRecordsMap,
            context.cashDividendRecords,
          )
        : null,
    volume:
      close !== null && !delisted && stockInfo?.quantity ? stockInfo.quantity : null,
  };
}

// CLDR sorts zh-Hant by stroke count by default. Node 22 (ICU 76.1), macOS Chrome 158,
// JavaScriptCore on macOS 26.7 and Safari on the iOS 26.2 simulator all sort stock
// names by stroke count.
const stockNameCollator = new Intl.Collator("zh-Hant");

const sortKeyToValue: Record<
  Exclude<MarketSortKey, "name">,
  (values: MarketStockValues) => number | null
> = {
  price: (values) => values.close,
  fluct: (values) => values.absoluteChangeRate,
  shares: (values) => values.shares,
  marketValue: (values) => values.marketValue,
  xirr: (values) => values.xirr,
  volume: (values) => values.volume,
};

/**
 * The values of the stocks the market page lists, in its order (FAV-R8). Without
 * `includesXirr`, each holding's XIRR, which is costly, is null.
 */
export function makeVisibleMarketStocks(
  context: MarketStocksContext,
  includesXirr = true,
): MarketStockValues[] {
  const keyword = context.searchText.trim().toLowerCase();
  const getName = (sid: string): string =>
    getStockName(sid, context.sidStockInfoMap, context.sidTradeRecordsMap);
  const visibleStocks = getAllMarketSids(
    context.tab,
    context.sidInventoryMap,
    context.favorites,
  )
    .filter((sid) => {
      if (!keyword) return true;
      return (
        sid.toLowerCase().includes(keyword) ||
        getName(sid).toLowerCase().includes(keyword)
      );
    })
    .map((sid) => makeMarketStockValues(sid, context, includesXirr));

  const { key, direction } = context.sort;
  const sign = direction === "asc" ? 1 : -1;
  if (key === "name") {
    return visibleStocks.sort(
      (left, right) =>
        sign * stockNameCollator.compare(getName(left.sid), getName(right.sid)),
    );
  }
  const getSortValue = sortKeyToValue[key];
  return visibleStocks.sort((leftStock, rightStock) => {
    const left = getSortValue(leftStock);
    const right = getSortValue(rightStock);

    // A stock whose sorted column shows "--" goes last in either direction (FAV-R8).
    if (left === null || right === null) {
      return Number(left === null) - Number(right === null);
    }
    return sign * (left - right);
  });
}

/** The stocks in the market page's order, computing XIRR only to sort by it. */
export function makeVisibleMarketSids(context: MarketStocksContext): string[] {
  return makeVisibleMarketStocks(context, context.sort.key === "xirr").map(
    (stock) => stock.sid,
  );
}

export const HISTORY_RANGES = ["1M", "1Q", "1Y"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];

export const HISTORY_RANGE_TO_DAYS: Record<HistoryRange, number> = {
  "1M": 30,
  "1Q": 91,
  "1Y": 365,
};

// Month words read naturally where a day count such as 91 would not, and the windows
// above are within a day or two of them.
export const HISTORY_RANGE_TO_NAME: Record<HistoryRange, string> = {
  "1M": "最近一個月",
  "1Q": "最近三個月",
  "1Y": "最近一年",
};

/**
 * The values of the `days` days up to `today` (both included), each with the value
 * before it; `days` of Infinity keeps every value. The value before is taken from
 * all the values, so the first point of a range still has a change when an earlier
 * value exists.
 *
 * `latest` is the last point, in place of the close of its own date. It is left out
 * when a later close exists, because the page still holds it from an earlier day, and
 * until the closes are fetched (STOCK-R5, MKT-R15).
 */
export function makeDailyHistory(
  dateToClose: Record<string, number> | undefined,
  latest: { date: string; value: number } | null,
  days: number,
  today: string,
): { dates: string[]; values: number[]; previousValues: (number | null)[] } {
  const dateToValue = { ...dateToClose };
  if (
    dateToClose &&
    latest &&
    Object.keys(dateToClose).every((date) => date <= latest.date)
  ) {
    dateToValue[latest.date] = latest.value;
  }
  const allDates = Object.keys(dateToValue).sort();
  let start = 0;
  if (Number.isFinite(days)) {
    const firstDate = addDays(today, -days + 1);
    start = allDates.findIndex((date) => date >= firstDate);
  }
  const dates = start === -1 ? [] : allDates.slice(start);
  return {
    dates,
    values: dates.map((date) => dateToValue[date]),
    previousValues: dates.map((_, index) =>
      start + index > 0 ? dateToValue[allDates[start + index - 1]] : null,
    ),
  };
}

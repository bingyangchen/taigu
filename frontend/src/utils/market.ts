import type {
  CashDividendRecord,
  MarketSort,
  MarketSortKey,
  MarketTab,
  StockInfo,
  StockWarehouse,
  TradeRecord,
} from "../types";
import { dateStringToDate, dateToDateString } from "./date";
import Util from "./util";

export const calculateMarketValue = (
  stockInfo: StockInfo | undefined,
  inventoryCosts: number[],
): number => {
  return (stockInfo?.close ?? 0) * inventoryCosts.length;
};

export const getSidMarketValueMap = (
  sidStockInfoMap: { [sid: string]: StockInfo },
  stockWarehouse: { [sid: string]: number[] },
): { [sid: string]: number } => {
  const result: { [sid: string]: number } = {};
  for (const [sid, inventoryCosts] of Object.entries(stockWarehouse)) {
    result[sid] = calculateMarketValue(sidStockInfoMap[sid], inventoryCosts);
  }
  return result;
};

export const getTotalMarketValue = (
  sidStockInfoMap: { [sid: string]: StockInfo },
  stockWarehouse: { [sid: string]: number[] },
): number => {
  let result = 0;
  for (const [sid, inventoryCosts] of Object.entries(stockWarehouse)) {
    result += calculateMarketValue(sidStockInfoMap[sid], inventoryCosts);
  }
  return result;
};

export interface MarketStocksContext {
  tab: MarketTab;
  searchText: string;
  sort: MarketSort;
  stockWarehouse: StockWarehouse;
  favorites: string[];
  sidStockInfoMap: { [sid: string]: StockInfo | undefined };
  sidTradeRecordsMap: { [sid: string]: TradeRecord[] };
  cashDividendRecords: CashDividendRecord[];
}

export function getAllMarketSids(
  tab: MarketTab,
  stockWarehouse: StockWarehouse,
  favorites: string[],
): string[] {
  return tab === "holding" ? Object.keys(stockWarehouse) : favorites;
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
export function getClose(stockInfo: StockInfo | undefined): number | null {
  return stockInfo && stockInfo.close > 0 ? stockInfo.close : null;
}

export function getStockXirr(
  sid: string,
  stockInfo: StockInfo | undefined,
  stockWarehouse: StockWarehouse,
  sidTradeRecordsMap: MarketStocksContext["sidTradeRecordsMap"],
  cashDividendRecords: CashDividendRecord[],
): number {
  const inventoryCosts = stockWarehouse[sid] ?? [];
  const marketValue = calculateMarketValue(stockInfo, inventoryCosts);
  return Util.calculateXIRR(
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
  const previousClose = close === null ? 0 : close - fluctPrice;
  const shares = context.stockWarehouse[sid]?.length ?? 0;
  return {
    sid,
    close,
    fluctPrice,
    absoluteChangeRate:
      previousClose === 0 ? null : Math.abs(fluctPrice / previousClose),
    shares,
    marketValue: close === null ? null : close * shares,
    xirr:
      includesXirr && context.tab === "holding" && close !== null
        ? getStockXirr(
            sid,
            stockInfo,
            context.stockWarehouse,
            context.sidTradeRecordsMap,
            context.cashDividendRecords,
          )
        : null,
    // A stock with no price shows no volume either (FAV-R10).
    volume: close !== null && stockInfo?.quantity ? stockInfo.quantity : null,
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
    context.stockWarehouse,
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

export type HistoryRange = "1M" | "1Q" | "1Y";

export const HISTORY_RANGE_TO_DAYS: Record<HistoryRange, number> = {
  "1M": 30,
  "1Q": 91,
  "1Y": 365,
};

// The chips abbreviate the range, so the text beside them spells it out. Month words
// read naturally where a day count such as 91 would not, and the windows above are
// within a day or two of them.
export const HISTORY_RANGE_TO_NAME: Record<HistoryRange, string> = {
  "1M": "最近一個月",
  "1Q": "最近三個月",
  "1Y": "最近一年",
};

/**
 * The values of the `days` days up to `today` (both included), each with the value
 * before it; `days` of Infinity keeps every value. The value before is taken from
 * all of `dateToValue`, so the first point of a range still has a change when an
 * earlier value exists (STOCK-R5, MKT-R15).
 */
export function makeDailyHistory(
  dateToValue: Record<string, number> | undefined,
  days: number,
  today: string,
): { dates: string[]; values: number[]; previousValues: (number | null)[] } {
  const values = dateToValue ?? {};
  const allDates = Object.keys(values).sort();
  let start = 0;
  if (Number.isFinite(days)) {
    const firstDay = dateStringToDate(today);
    firstDay.setDate(firstDay.getDate() - days + 1);
    const firstDate = dateToDateString(firstDay);
    start = allDates.findIndex((date) => date >= firstDate);
  }
  const dates = start === -1 ? [] : allDates.slice(start);
  return {
    dates,
    values: dates.map((date) => values[date]),
    previousValues: dates.map((_, index) =>
      start + index > 0 ? values[allDates[start + index - 1]] : null,
    ),
  };
}

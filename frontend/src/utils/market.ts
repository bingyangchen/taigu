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

export interface MarketSidsContext {
  tab: MarketTab;
  searchText: string;
  sort: MarketSort;
  stockWarehouse: StockWarehouse;
  favorites: string[];
  sidStockInfoMap: { [sid: string]: StockInfo | undefined };
  sidTradeRecordsMap: { [sid: string]: TradeRecord[] };
  sidCashInvestedMap: { [sid: string]: number };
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
  sidStockInfoMap: MarketSidsContext["sidStockInfoMap"],
  sidTradeRecordsMap: MarketSidsContext["sidTradeRecordsMap"],
): string {
  return (
    sidStockInfoMap[sid]?.name ?? sidTradeRecordsMap[sid]?.[0]?.company_name ?? sid
  );
}

/** The stock's price, or null while it has none, where the market page shows "--". */
export function getClose(stockInfo: StockInfo | undefined): number | null {
  return stockInfo && stockInfo.close > 0 ? stockInfo.close : null;
}

/** The day's volume, or null where the market page shows "--". */
export function getVolume(stockInfo: StockInfo | undefined): number | null {
  return stockInfo?.quantity ? stockInfo.quantity : null;
}

export function getAverageCost(
  sid: string,
  stockWarehouse: StockWarehouse,
  sidCashInvestedMap: MarketSidsContext["sidCashInvestedMap"],
): number {
  const inventory = stockWarehouse[sid]?.length ?? 0;
  return inventory > 0 ? (sidCashInvestedMap[sid] ?? 0) / inventory : 0;
}

export function getStockXirr(
  sid: string,
  stockInfo: StockInfo | undefined,
  stockWarehouse: StockWarehouse,
  sidTradeRecordsMap: MarketSidsContext["sidTradeRecordsMap"],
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

export function getAbsoluteFluctPercent(stockInfo: StockInfo | undefined): number {
  if (!stockInfo || stockInfo.fluct_price === 0) return 0;
  const previousClose = stockInfo.close - stockInfo.fluct_price;
  if (previousClose === 0) return 0;
  return Math.abs(stockInfo.fluct_price / previousClose);
}

const stockNameCollator = new Intl.Collator("zh-Hant");

/** The number a sort compares, or null where its column shows "--" (FAV-R8). */
function getNumericSortValue(
  sid: string,
  key: Exclude<MarketSortKey, "name">,
  context: MarketSidsContext,
): number | null {
  const stockInfo = context.sidStockInfoMap[sid];
  const close = getClose(stockInfo);
  switch (key) {
    case "price":
      return close;
    case "fluct":
      return close === null ? null : getAbsoluteFluctPercent(stockInfo);
    case "shares":
      return context.stockWarehouse[sid]?.length ?? 0;
    case "averageCost":
      return getAverageCost(sid, context.stockWarehouse, context.sidCashInvestedMap);
    case "marketValue":
      return close === null ? null : close * (context.stockWarehouse[sid]?.length ?? 0);
    case "xirr":
      return close === null
        ? null
        : getStockXirr(
            sid,
            stockInfo,
            context.stockWarehouse,
            context.sidTradeRecordsMap,
            context.cashDividendRecords,
          );
    case "volume":
      return getVolume(stockInfo);
  }
}

export function getVisibleMarketSids(context: MarketSidsContext): string[] {
  const keyword = context.searchText.trim().toLowerCase();
  const getName = (sid: string): string =>
    getStockName(sid, context.sidStockInfoMap, context.sidTradeRecordsMap);
  const visibleSids = getAllMarketSids(
    context.tab,
    context.stockWarehouse,
    context.favorites,
  ).filter((sid) => {
    if (!keyword) return true;
    return (
      sid.toLowerCase().includes(keyword) ||
      getName(sid).toLowerCase().includes(keyword)
    );
  });

  const { key, direction } = context.sort;
  const sign = direction === "asc" ? 1 : -1;
  if (key === "name") {
    return visibleSids.sort(
      (leftSid, rightSid) =>
        sign * stockNameCollator.compare(getName(leftSid), getName(rightSid)),
    );
  }

  // Computed once per stock rather than in the comparator, which compares each stock
  // several times, since a XIRR is costly.
  const sidToValue = new Map(
    visibleSids.map((sid) => [sid, getNumericSortValue(sid, key, context)]),
  );
  return visibleSids.sort((leftSid, rightSid) => {
    const left = sidToValue.get(leftSid) ?? null;
    const right = sidToValue.get(rightSid) ?? null;
    // A stock whose sorted column shows "--" goes last in either direction (FAV-R8).
    if (left === null || right === null) {
      return Number(left === null) - Number(right === null);
    }
    return sign * (left - right);
  });
}

/**
 * The closes of the `days` days up to `today` (both included), each with the close
 * before it. The close before is taken from all of `dateToClose`, so the first
 * point of a range still has a change when an earlier close exists (STOCK-R5).
 */
export function makeStockPriceHistory(
  dateToClose: Record<string, number> | undefined,
  days: number,
  today: string,
): { dates: string[]; values: number[]; previousValues: (number | null)[] } {
  const closes = dateToClose ?? {};
  const allDates = Object.keys(closes).sort();
  const firstDay = dateStringToDate(today);
  firstDay.setDate(firstDay.getDate() - days + 1);
  const firstDate = dateToDateString(firstDay);
  const start = allDates.findIndex((date) => date >= firstDate);
  const dates = start === -1 ? [] : allDates.slice(start);
  return {
    dates,
    values: dates.map((date) => closes[date]),
    previousValues: dates.map((_, index) =>
      start + index > 0 ? closes[allDates[start + index - 1]] : null,
    ),
  };
}

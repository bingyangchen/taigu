import type { StockInfo } from "../types";

/**
 * What `market/current-stock-info` returns of a listed stock with a quote, except for
 * the given `fields`.
 */
export function makeStockInfo(
  fields: Pick<StockInfo, "sid" | "name"> & Partial<StockInfo>,
): StockInfo {
  return {
    quantity: 1000,
    close: 100,
    fluct_price: 0,
    is_delisted: false,
    date: "2026-10-21",
    security_type: "stock",
    ...fields,
  };
}

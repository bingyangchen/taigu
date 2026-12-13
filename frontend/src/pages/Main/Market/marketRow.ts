import { formatSignedRate, roundRate } from "../../../components/rateFormat";
import { formatTrimmedStockPrice } from "../../../components/stockPriceFormat";
import type { MarketStockValues } from "../../../utils/market";
import { SHARES_PER_LOT } from "../../../utils/recordEditor";

export type Tone = "up" | "down" | "neutral";

/** What the market page shows for one stock, in the table or in a two-line row. */
export interface MarketRow extends MarketStockValues {
  name: string;
  changeText: string;
  planText: string | null;
}

/** How many placeholder rows the list or the table shows while it loads. */
export const SKELETON_ROW_COUNT = 6;

/** The word a screen reader hears before a change, whose arrow it does not read. */
export const toneToChangeWord: Record<Tone, string> = {
  up: "上漲",
  down: "下跌",
  neutral: "",
};

export function formatClose(close: number | null): string {
  return close === null ? "--" : formatTrimmedStockPrice(close);
}

export function getPriceTone(fluctPrice: number): Tone {
  return fluctPrice > 0 ? "up" : fluctPrice < 0 ? "down" : "neutral";
}

/** The tone of a row's change, which a delisted stock does not have (MKT-R25). */
export function getChangeTone(row: MarketStockValues): Tone {
  return row.isDelisted ? "neutral" : getPriceTone(row.fluctPrice);
}

/** The tone of the rate as shown, so +0.001% reads as flat, as its "0.00%" does. */
export function getReturnTone(xirr: number | null): Tone {
  const shownXirr = xirr === null ? 0 : roundRate(xirr);
  return shownXirr > 0 ? "up" : shownXirr < 0 ? "down" : "neutral";
}

export function formatXirr(xirr: number | null): string {
  return xirr === null ? "--" : `${formatSignedRate(xirr)}%`;
}

/** The volume in lots without the unit, as the table's 成交量（張） column shows it. */
export function formatVolumeLots(quantity: number | null): string {
  return quantity === null
    ? "--"
    : Math.round(quantity / SHARES_PER_LOT).toLocaleString();
}

/** The volume with its unit, as "3,500 張" or "2.5 萬張", for the two-line rows. */
export function formatVolume(quantity: number | null): string {
  if (quantity === null) return "--";
  const lots = quantity / SHARES_PER_LOT;
  return lots >= 10000
    ? // Rounded in whole thousands of lots, since toFixed would round 3.55 down.
      `${(Math.round(lots / 1000) / 10).toFixed(1)} 萬張`
    : `${formatVolumeLots(quantity)} 張`;
}

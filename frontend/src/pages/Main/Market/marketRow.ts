import { formatSignedRate, roundRate } from "../../../components/rateFormat";

export type Tone = "up" | "down" | "neutral";

/** What the market page shows for one stock, in the table or in a two-line row. */
export interface MarketRow {
  sid: string;
  name: string;
  /** Null while the stock has no price, where the page shows "--". */
  close: number | null;
  fluctPrice: number;
  changeText: string;
  shares: number;
  averageCost: number;
  marketValue: number | null;
  xirr: number | null;
  volume: number | null;
  planText: string | null;
}

export function getPriceTone(fluctPrice: number): Tone {
  return fluctPrice > 0 ? "up" : fluctPrice < 0 ? "down" : "neutral";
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
  if (quantity === null) return "--";
  const lots = quantity >= 1000 ? quantity / 1000 : quantity;
  return lots >= 10000
    ? `${(lots / 10000).toFixed(1)} 萬`
    : Math.round(lots).toLocaleString();
}

/** The volume with its unit, as "3,500 張" or "2.5 萬張". */
export function formatVolume(quantity: number | null): string {
  const lotsText = formatVolumeLots(quantity);
  if (quantity === null) return lotsText;
  return lotsText.endsWith("萬") ? `${lotsText}張` : `${lotsText} 張`;
}

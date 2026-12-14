import type { InventoryLot, TradeRecord } from "../types";
import { getYear } from "./date";

/** What one stock's trade records add up to under HOLD-R2. */
export interface StockLedger {
  /** The shares in the inventory, oldest buy first. */
  lots: InventoryLot[];

  /** Sold shares that no later buy has covered yet. */
  uncoveredQuantity: number;

  /** The capital gain (PERF-R11) by the year it counts in (PERF-R18). */
  yearToGain: { [year: string]: number };

  /** The cash invested (HOLD-R3) at the end of each deal date, oldest first. */
  cashInvestedByDealDate: [string, number][];
}

/** HOLD-R2 handles trade records by deal date, and records of one date as added. */
export function compareTradeRecords(
  left: Pick<TradeRecord, "deal_time" | "id">,
  right: Pick<TradeRecord, "deal_time" | "id">,
): number {
  return left.deal_time.localeCompare(right.deal_time) || left.id - right.id;
}

export function calculateShares(ledger: StockLedger): number {
  return (
    ledger.lots.reduce((sum, lot) => sum + lot.quantity, 0) - ledger.uncoveredQuantity
  );
}

export function calculateCashInvested(lots: InventoryLot[]): number {
  return lots.reduce((sum, lot) => sum + lot.quantity * lot.price, 0);
}

/** Shares a sell took beyond the inventory, at its deal price (HOLD-R2). */
type UncoveredSell = { quantity: number; price: number };

/**
 * One stock's inventory, capital gains and cash invested. Shares a sell takes beyond
 * the inventory wait for the next buys, which cover them before adding to it (HOLD-R2).
 */
export function makeStockLedger(tradeRecords: TradeRecord[]): StockLedger {
  const lots: InventoryLot[] = [];
  const uncoveredSells: UncoveredSell[] = [];
  const yearToGain: { [year: string]: number } = {};
  const cashInvestedByDealDate: [string, number][] = [];

  const sortedRecords = [...tradeRecords].sort(compareTradeRecords);
  sortedRecords.forEach((record, index) => {
    const isBuy = record.deal_quantity > 0;

    // A buy matches the uncovered sells and a sell the inventory, oldest first.
    const openLots = isBuy ? uncoveredSells : lots;
    let quantityLeft = Math.abs(record.deal_quantity);
    while (quantityLeft > 0 && openLots.length > 0) {
      const openLot = openLots[0];
      const matchedQuantity = Math.min(quantityLeft, openLot.quantity);
      const [sellPrice, buyPrice] = isBuy
        ? [openLot.price, record.deal_price]
        : [record.deal_price, openLot.price];

      // Records go in date order, so this record is the later of the two (PERF-R18).
      const year = getYear(record.deal_time);
      yearToGain[year] =
        (yearToGain[year] ?? 0) + (sellPrice - buyPrice) * matchedQuantity;
      quantityLeft -= matchedQuantity;
      if (matchedQuantity === openLot.quantity) openLots.shift();
      else openLot.quantity -= matchedQuantity;
    }
    if (quantityLeft > 0) {
      (isBuy ? lots : uncoveredSells).push({
        quantity: quantityLeft,
        price: record.deal_price,
      });
    }

    if (sortedRecords[index + 1]?.deal_time !== record.deal_time) {
      cashInvestedByDealDate.push([record.deal_time, calculateCashInvested(lots)]);
    }
  });

  return {
    lots,
    uncoveredQuantity: uncoveredSells.reduce((sum, lot) => sum + lot.quantity, 0),
    yearToGain,
    cashInvestedByDealDate,
  };
}

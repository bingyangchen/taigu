import type { InventoryLot, SidYearlyGainMap, TradeRecord } from "../types";
import { sumAmounts } from "./amount";
import { addDays, getDateStringList, getDaysBetween, getYear } from "./date";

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

/** What all of an account's trade records add up to. */
export interface AccountLedger {
  /** In the order HOLD-R2 handles them. */
  sidTradeRecordsMap: { [sid: string]: TradeRecord[] };

  /** The inventory of each holding (HOLD-R1); a stock the user does not hold has none. */
  sidInventoryMap: { [sid: string]: InventoryLot[] };

  /** The share count of each traded stock (HOLD-R1), below 0 when sells exceed buys. */
  sidSharesMap: { [sid: string]: number };
  sidCashInvestedMap: { [sid: string]: number };
  sidGainMap: { [sid: string]: number };
  sidYearlyGainMap: SidYearlyGainMap;
  totalCashInvested: number;
  grossHandlingFee: number;

  /** The cash invested in every stock at the end of each deal date, oldest first. */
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
  return sumAmounts(lots.map((lot) => lot.quantity * lot.price));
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

  // Kept up with each record: adding the lots up again on every deal date takes
  // quadratic time for a stock the user buys regularly and never sells.
  let cashInvested = 0;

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
      const previousCost = openLot.quantity * openLot.price;
      openLot.quantity -= matchedQuantity;
      if (!isBuy) {
        cashInvested = sumAmounts([
          cashInvested,
          -previousCost,
          openLot.quantity * openLot.price,
        ]);
      }
      quantityLeft -= matchedQuantity;
      if (openLot.quantity === 0) openLots.shift();
    }
    if (quantityLeft > 0) {
      (isBuy ? lots : uncoveredSells).push({
        quantity: quantityLeft,
        price: record.deal_price,
      });
      if (isBuy) {
        cashInvested = sumAmounts([cashInvested, quantityLeft * record.deal_price]);
      }
    }

    if (sortedRecords[index + 1]?.deal_time !== record.deal_time) {
      cashInvestedByDealDate.push([record.deal_time, cashInvested]);
    }
  });

  return {
    lots,
    uncoveredQuantity: uncoveredSells.reduce((sum, lot) => sum + lot.quantity, 0),
    yearToGain,
    cashInvestedByDealDate,
  };
}

export function makeAccountLedger(tradeRecords: TradeRecord[]): AccountLedger {
  const sidTradeRecordsMap: { [sid: string]: TradeRecord[] } = {};
  for (const record of [...tradeRecords].sort(compareTradeRecords)) {
    (sidTradeRecordsMap[record.sid] ??= []).push(record);
  }

  const accountLedger: AccountLedger = {
    sidTradeRecordsMap,
    sidInventoryMap: {},
    sidSharesMap: {},
    sidCashInvestedMap: {},
    sidGainMap: {},
    sidYearlyGainMap: {},
    totalCashInvested: 0,
    grossHandlingFee: tradeRecords.reduce(
      (sum, record) => sum + record.handling_fee,
      0,
    ),
    cashInvestedByDealDate: [],
  };
  const stockLedgers: StockLedger[] = [];
  for (const [sid, stockTradeRecords] of Object.entries(sidTradeRecordsMap)) {
    const ledger = makeStockLedger(stockTradeRecords);
    stockLedgers.push(ledger);
    // A stock with lots is a holding (HOLD-R1): a buy covers uncovered sells before it
    // adds lots, so a ledger never has both, and it has lots exactly when its share
    // count is above 0.
    if (ledger.lots.length > 0) accountLedger.sidInventoryMap[sid] = ledger.lots;
    accountLedger.sidSharesMap[sid] = calculateShares(ledger);
    accountLedger.sidCashInvestedMap[sid] = calculateCashInvested(ledger.lots);
    accountLedger.sidGainMap[sid] = Object.values(ledger.yearToGain).reduce(
      (sum, gain) => sum + gain,
      0,
    );
    accountLedger.sidYearlyGainMap[sid] = ledger.yearToGain;
  }
  accountLedger.totalCashInvested = sumAmounts(
    Object.values(accountLedger.sidCashInvestedMap),
  );
  accountLedger.cashInvestedByDealDate = addUpCashInvested(stockLedgers);
  return accountLedger;
}

/**
 * The cash invested at the end of each of the last `dayCount` days up to `today`, from
 * the first deal date on (PERF-R3). `cashInvestedByDealDate` is an account ledger's.
 */
export function makeDailyCashInvested(
  cashInvestedByDealDate: [string, number][],
  today: string,
  dayCount: number,
): { dates: string[]; values: number[] } {
  if (cashInvestedByDealDate.length === 0) return { dates: [], values: [] };
  const [firstDealDate] = cashInvestedByDealDate[0];
  const daysBeforeToday = Math.min(dayCount - 1, getDaysBetween(firstDealDate, today));
  const dates = getDateStringList(addDays(today, -daysBeforeToday), today);

  let cashInvested = 0;
  let nextIndex = 0;
  const values = dates.map((date) => {
    while (cashInvestedByDealDate[nextIndex]?.[0] <= date) {
      cashInvested = cashInvestedByDealDate[nextIndex][1];
      nextIndex += 1;
    }
    return Math.round(cashInvested);
  });
  return { dates, values };
}

function addUpCashInvested(stockLedgers: StockLedger[]): [string, number][] {
  const dateToChange = new Map<string, number>();
  for (const ledger of stockLedgers) {
    let previousCashInvested = 0;
    for (const [date, cashInvested] of ledger.cashInvestedByDealDate) {
      dateToChange.set(
        date,
        sumAmounts([dateToChange.get(date) ?? 0, cashInvested, -previousCashInvested]),
      );
      previousCashInvested = cashInvested;
    }
  }
  let totalCashInvested = 0;
  return [...dateToChange.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, change]) => {
      totalCashInvested = sumAmounts([totalCashInvested, change]);
      return [date, totalCashInvested];
    });
}

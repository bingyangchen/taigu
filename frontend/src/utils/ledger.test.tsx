import { expect, test } from "vitest";

import type { TradeRecord } from "../types";
import { calculateShares, makeStockLedger } from "./ledger";

let nextId = 1;

function trade(
  date: string,
  quantity: number,
  price: number,
  id = nextId++,
): TradeRecord {
  return {
    id,
    deal_time: date,
    sid: "2330",
    company_name: "台積電",
    deal_price: price,
    deal_quantity: quantity,
    handling_fee: 0,
  };
}

test("a sale takes the earliest buys and counts its gain in its own year", () => {
  const ledger = makeStockLedger([
    trade("2024-03-01", 1000, 100),
    trade("2025-06-02", -400, 120),
    trade("2026-01-01", -500, 90),
  ]);

  expect(ledger.lots).toEqual([{ quantity: 100, price: 100 }]);
  expect(ledger.yearToGain).toEqual({ "2025": 8000, "2026": -5000 });
  expect(calculateShares(ledger)).toBe(100);
});

test("later buys cover the shares sold beyond the inventory before adding to it", () => {
  const ledger = makeStockLedger([
    trade("2024-01-02", 1000, 100),
    trade("2024-02-01", -1500, 130),
    trade("2024-03-01", 200, 125),
    trade("2024-04-01", 1000, 120),
  ]);

  expect(ledger.lots).toEqual([{ quantity: 700, price: 120 }]);
  expect(ledger.uncoveredQuantity).toBe(0);
  // 1,000 × (130 − 100) + 200 × (130 − 125) + 300 × (130 − 120)
  expect(ledger.yearToGain).toEqual({ "2024": 34000 });
});

test("shares sold beyond every buy stay uncovered", () => {
  const ledger = makeStockLedger([trade("2024-01-02", -500, 600)]);

  expect(ledger.lots).toEqual([]);
  expect(ledger.uncoveredQuantity).toBe(500);
  expect(ledger.yearToGain).toEqual({});
  expect(calculateShares(ledger)).toBe(-500);
});

test("records of one date go in the order they were added, whatever the input order", () => {
  const ledger = makeStockLedger([
    trade("2024-01-03", -1000, 120, 3),
    trade("2024-01-02", 1000, 110, 2),
    trade("2024-01-02", 1000, 100, 1),
  ]);

  expect(ledger.lots).toEqual([{ quantity: 1000, price: 110 }]);
});

test("a buy at 0 stays in the inventory", () => {
  const ledger = makeStockLedger([
    trade("2024-01-02", 1000, 500),
    trade("2024-07-01", 100, 0),
    trade("2024-08-01", -1000, 600),
  ]);

  expect(ledger.lots).toEqual([{ quantity: 100, price: 0 }]);
});

test("gives the cash invested at the end of each deal date", () => {
  const ledger = makeStockLedger([
    trade("2024-01-02", 1000, 100),
    trade("2024-01-02", 500, 110),
    trade("2024-01-05", -1200, 120),
    trade("2024-01-09", -300, 120),
  ]);

  expect(ledger.cashInvestedByDealDate).toEqual([
    ["2024-01-02", 155000],
    ["2024-01-05", 33000],
    ["2024-01-09", 0],
  ]);
});

import { expect, test } from "vitest";

import type { TradeRecord } from "../types";
import {
  calculateShares,
  makeAccountLedger,
  makeDailyCashInvested,
  makeStockLedger,
} from "./ledger";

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

test("adds up the stocks of an account", () => {
  const records: TradeRecord[] = [
    { ...trade("2024-02-01", -500, 130), handling_fee: 30 },
    { ...trade("2024-01-02", 1000, 100), handling_fee: 20 },
    { ...trade("2024-01-02", 200, 50), sid: "2317", handling_fee: 5 },
    { ...trade("2024-02-01", -200, 40), sid: "2317", handling_fee: 5 },
    { ...trade("2024-01-05", -100, 30), sid: "2002", handling_fee: 1 },
  ];
  const ledger = makeAccountLedger(records);

  expect(ledger).toEqual({
    sidTradeRecordsMap: {
      "2330": [records[1], records[0]],
      "2317": [records[2], records[3]],
      "2002": [records[4]],
    },
    sidInventoryMap: { "2330": [{ quantity: 500, price: 100 }] },
    sidSharesMap: { "2330": 500, "2317": 0, "2002": -100 },
    sidCashInvestedMap: { "2330": 50000, "2317": 0, "2002": 0 },
    sidGainMap: { "2330": 15000, "2317": -2000, "2002": 0 },
    sidYearlyGainMap: {
      "2330": { "2024": 15000 },
      "2317": { "2024": -2000 },
      "2002": {},
    },
    totalCashInvested: 50000,
    grossHandlingFee: 61,
    cashInvestedByDealDate: [
      ["2024-01-02", 110000],
      ["2024-01-05", 110000],
      ["2024-02-01", 50000],
    ],
  });
});

test("gives the cash invested on the last days, from the first deal date at the earliest", () => {
  const cashInvestedByDealDate: [string, number][] = [
    ["2024-01-02", 100],
    ["2024-01-04", 300.6],
  ];

  expect(makeDailyCashInvested(cashInvestedByDealDate, "2024-01-06", 4)).toEqual({
    dates: ["2024-01-03", "2024-01-04", "2024-01-05", "2024-01-06"],
    values: [100, 301, 301, 301],
  });
  for (const dayCount of [30, Infinity]) {
    expect(
      makeDailyCashInvested(cashInvestedByDealDate, "2024-01-04", dayCount),
    ).toEqual({
      dates: ["2024-01-02", "2024-01-03", "2024-01-04"],
      values: [100, 100, 301],
    });
  }
});

test("has no daily cash invested before the first deal date", () => {
  expect(makeDailyCashInvested([], "2024-01-06", 30)).toEqual({
    dates: [],
    values: [],
  });
  expect(makeDailyCashInvested([["2024-01-07", 100]], "2024-01-06", 30)).toEqual({
    dates: [],
    values: [],
  });
});

test("adds the cash invested up without binary error", () => {
  expect(100 * 1.005).toBeLessThan(100.5);
  const ledger = makeAccountLedger([
    trade("2024-01-02", 100, 1.005),
    trade("2024-01-03", 100, 1.005),
    trade("2024-01-04", -100, 2.01),
  ]);

  expect(ledger.cashInvestedByDealDate).toEqual([
    ["2024-01-02", 100.5],
    ["2024-01-03", 201],
    ["2024-01-04", 100.5],
  ]);
  expect(ledger.totalCashInvested).toBe(100.5);
});

test("leaves nothing invested once shares at a price of many decimals are sold", () => {
  const { cashInvestedByDealDate } = makeAccountLedger([
    trade("2024-01-02", 3, 33.333333),
    trade("2024-01-03", -1, 40),
    trade("2024-01-04", -2, 40),
  ]);
  expect(cashInvestedByDealDate[2]).toEqual(["2024-01-04", 0]);
});

test("gives 0, not -0, once everything is sold", () => {
  const { cashInvestedByDealDate } = makeAccountLedger([
    trade("2024-01-02", 3, 0.1),
    trade("2024-01-03", 3, 0.2),
    trade("2024-01-04", -6, 1),
  ]);
  const { values } = makeDailyCashInvested(cashInvestedByDealDate, "2024-01-04", 1);

  expect(values).toEqual([0]);
});

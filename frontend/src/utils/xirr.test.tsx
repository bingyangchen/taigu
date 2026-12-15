import { beforeEach, expect, test, vi } from "vitest";

import { DEVICE_CLOCKS, setTaiwanTime, switchTimeZone } from "../testing/timeZone";
import type { CashDividendRecord, TradeRecord } from "../types";
import { calculateXirr } from "./xirr";

// 12:00 in Taiwan, so "today" is the same date in UTC and in Taiwan.
const NOW = new Date("2026-08-03T04:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

function daysAgo(days: number): string {
  const date = new Date(NOW);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** A sell has negative shares. */
function trade(days: number, shares: number, price: number): TradeRecord {
  return {
    id: 1,
    sid: "2330",
    company_name: "台積電",
    deal_time: daysAgo(days),
    deal_price: price,
    deal_quantity: shares,
    handling_fee: 0,
  };
}

function dividend(days: number, amount: number): CashDividendRecord {
  return {
    id: 1,
    sid: "2330",
    company_name: "台積電",
    deal_time: daysAgo(days),
    cash_dividend: amount,
  };
}

test.each([
  {
    case: "a single buy worth 10% more a year later",
    trades: [trade(365, 1000, 100)],
    marketValue: 110_000,
    xirr: 0.1,
  },
  {
    case: "a sale at 10% more 30 days ago",
    trades: [trade(365, 1000, 100), trade(30, -1000, 110)],
    marketValue: 0,
    xirr: 1.1 ** (365 / 335) - 1,
  },
  {
    case: "two roots, the smaller below −99%",
    trades: [
      trade(365, 1000, 100),
      trade(200, -1000, 110),
      trade(10, 1000, 110),
      trade(10, -1000, 109),
    ],
    marketValue: 0,
    xirr: 0.2124,
  },
])("computes the largest root for $case", ({ trades, marketValue, xirr }) => {
  expect(calculateXirr(trades, [], [], marketValue)).toBeCloseTo(xirr, 4);
});

test.each([
  {
    case: "a day trade with a gain",
    trades: [trade(10, 1000, 100), trade(10, -1000, 110)],
  },
  {
    case: "a day trade with a loss",
    trades: [trade(10, 1000, 100), trade(10, -1000, 99)],
  },
  {
    case: "a day trade that breaks even",
    trades: [trade(10, 1000, 100), trade(10, -1000, 100)],
  },
  {
    // 33.3 × 100 + 33.3 × 900 − 33.3 × 1,000 adds up to about 7.3e-12 in floating point.
    case: "a day trade that breaks even with a floating-point error",
    trades: [trade(10, 100, 33.3), trade(10, 900, 33.3), trade(10, -1000, 33.3)],
  },
])("returns null for $case with no holdings left", ({ trades }) => {
  expect(calculateXirr(trades, [], [], 0)).toBeNull();
});

test("returns null while a holding has no price", () => {
  expect(
    calculateXirr([trade(365, 1000, 100), trade(200, 1000, 100)], [], [], null),
  ).toBeNull();
});

test("returns null when the first cash flow is an income", () => {
  expect(calculateXirr([], [], [dividend(10, 3000)], 0)).toBeNull();
  expect(
    calculateXirr([trade(5, 1000, 100)], [], [dividend(10, 3000)], 100_000),
  ).toBeNull();
});

test("shows a rate below −99% as −99%", () => {
  expect(calculateXirr([trade(365, 1000, 100)], [], [], 1)).toBe(-0.99);
});

test("keeps the terms within floating-point range near −100%", () => {
  // Over 50 years, a rate near −100% makes a discount factor overflow.
  expect(
    calculateXirr([trade(365 * 50, 1000, 100), trade(1, 1000, 100)], [], [], 1),
  ).toBe(-0.99);
});

test.each(DEVICE_CLOCKS)(
  "counts the days up to Taiwan's today ($timeZone, $time in Taiwan)",
  ({ timeZone, time }) => {
    switchTimeZone(timeZone);
    setTaiwanTime(`2026-08-03T${time}`);
    const buy = { ...trade(0, 1000, 100), deal_time: "2025-08-03" };

    expect(calculateXirr([buy], [], [], 110_000)).toBeCloseTo(0.1, 6);
  },
);

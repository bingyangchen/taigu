import { expect, test } from "vitest";

import { getWaterfallAxis, getYearAxis } from "./earningAmounts";

test("the yearly chart's ticks are whole dollars even when the amounts are tiny", () => {
  const { ticks } = getYearAxis([
    { year: "2025", gain: 0, cashDividend: 1, amount: 1 },
    { year: "2026", gain: 0, cashDividend: 0, amount: 0 },
  ]);

  expect(ticks.every(Number.isInteger)).toBe(true);
});

test("the waterfall's ticks are whole dollars when a step of 2.5 would fit", () => {
  expect(getWaterfallAxis([12]).ticks.every(Number.isInteger)).toBe(true);
});

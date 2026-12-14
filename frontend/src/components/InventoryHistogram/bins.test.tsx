import { expect, test } from "vitest";

import { makeInventoryBins } from "./bins";

test("starts the first bin at the lowest price and ends at the highest", () => {
  // 1,500 shares make 12 bins by Sturges' rule, so the step of 50 / 12 becomes 5.
  expect(
    makeInventoryBins([
      { quantity: 1000, price: 500 },
      { quantity: 500, price: 550 },
    ]),
  ).toEqual([
    { low: 500, high: 505, shares: 1000 },
    ...[505, 510, 515, 520, 525, 530, 535, 540, 545].map((low) => ({
      low,
      high: low + 5,
      shares: 0,
    })),
    { low: 550, high: 555, shares: 500 },
  ]);
});

test("puts every share of one price in a single bin", () => {
  expect(makeInventoryBins([{ quantity: 500, price: 120 }])).toEqual([
    { low: 120, high: 120, shares: 500 },
  ]);
  expect(
    makeInventoryBins([
      { quantity: 60, price: 0 },
      { quantity: 40, price: 0 },
    ]),
  ).toEqual([{ low: 0, high: 0, shares: 100 }]);
});

test("puts a price on a decimal bin edge in the bin it starts", () => {
  // 8 shares make 4 bins, so the step of 0.2 / 4 becomes 0.05.
  expect(
    makeInventoryBins([
      { quantity: 4, price: 0.1 },
      { quantity: 4, price: 0.3 },
    ]),
  ).toEqual([
    { low: 0.1, high: 0.15, shares: 4 },
    { low: 0.15, high: 0.2, shares: 0 },
    { low: 0.2, high: 0.25, shares: 0 },
    { low: 0.25, high: 0.3, shares: 0 },
    { low: 0.3, high: 0.35, shares: 4 },
  ]);
});

test("rounds the step up to the next power of ten", () => {
  // 2 shares make 2 bins, so the step of 19 / 2 = 9.5 becomes 10.
  expect(
    makeInventoryBins([
      { quantity: 1, price: 1 },
      { quantity: 1, price: 20 },
    ]),
  ).toEqual([
    { low: 0, high: 10, shares: 1 },
    { low: 10, high: 20, shares: 0 },
    { low: 20, high: 30, shares: 1 },
  ]);
});

test("keeps a price just below a wide bin's edge in that bin", () => {
  // 2 shares make 2 bins, so the step of 499.9999 / 2 becomes 500.
  expect(
    makeInventoryBins([
      { quantity: 1, price: 1000 },
      { quantity: 1, price: 1499.9999 },
    ]),
  ).toEqual([{ low: 1000, high: 1500, shares: 2 }]);
});

test("never makes a bin narrower than the smallest price step", () => {
  // 2,000 shares make 12 bins, but a step of 0.0001 / 12 would split no prices.
  expect(
    makeInventoryBins([
      { quantity: 1000, price: 0.0001 },
      { quantity: 1000, price: 0.0002 },
    ]),
  ).toEqual([
    { low: 0.0001, high: 0.0002, shares: 1000 },
    { low: 0.0002, high: 0.0003, shares: 1000 },
  ]);
});

/** @vitest-environment node */

import { expect, test } from "vitest";

import type { MarketSort, StockInfo } from "../types";
import {
  getVisibleMarketSids,
  makeStockPriceHistory,
  type MarketSidsContext,
} from "./market";

const DATE_TO_CLOSE = {
  "2025-10-21": 17,
  "2025-10-22": 18,
  "2026-09-21": 19,
  "2026-09-22": 20,
  "2026-10-20": 20.5,
  "2026-10-21": 23.45,
};

test("keeps the closes of the range's days, today included", () => {
  expect(makeStockPriceHistory(DATE_TO_CLOSE, 30, "2026-10-21").dates).toEqual([
    "2026-09-22",
    "2026-10-20",
    "2026-10-21",
  ]);
  expect(makeStockPriceHistory(DATE_TO_CLOSE, 365, "2026-10-21").dates).toEqual(
    Object.keys(DATE_TO_CLOSE).slice(1),
  );
});

test("[STOCK-R5.4] takes the close before the range's first point from all the closes", () => {
  expect(makeStockPriceHistory(DATE_TO_CLOSE, 30, "2026-10-21")).toEqual({
    dates: ["2026-09-22", "2026-10-20", "2026-10-21"],
    values: [20, 20.5, 23.45],
    previousValues: [19, 20, 20.5],
  });
  expect(
    makeStockPriceHistory(DATE_TO_CLOSE, 365, "2026-10-21").previousValues[0],
  ).toBe(17);
  expect(
    makeStockPriceHistory({ "2026-10-20": 20 }, 30, "2026-10-21").previousValues,
  ).toEqual([null]);
});

test("has no points when the range has no closes", () => {
  expect(makeStockPriceHistory({ "2026-01-02": 10 }, 30, "2026-10-21")).toEqual({
    dates: [],
    values: [],
    previousValues: [],
  });
  expect(makeStockPriceHistory(undefined, 30, "2026-10-21").dates).toEqual([]);
});

function makeStockInfo(
  sid: string,
  name: string,
  close: number,
  fluctPrice = 0,
): StockInfo {
  return { sid, name, quantity: 0, close, fluct_price: fluctPrice };
}

function makeContext(
  sort: MarketSort,
  overrides: Partial<MarketSidsContext> = {},
): MarketSidsContext {
  return {
    tab: "favorites",
    searchText: "",
    sort,
    stockWarehouse: {},
    favorites: [],
    sidStockInfoMap: {},
    sidTradeRecordsMap: {},
    sidCashInvestedMap: {},
    cashDividendRecords: [],
    ...overrides,
  };
}

const PRICED_FAVORITES: Partial<MarketSidsContext> = {
  favorites: ["2330", "2317", "0050"],
  sidStockInfoMap: {
    "2330": makeStockInfo("2330", "台積電", 1010, 10),
    "2317": makeStockInfo("2317", "鴻海", 194, -6),
    "0050": makeStockInfo("0050", "元大台灣50", 204, 4),
  },
};

test("[FAV-R8.1] sorts by the size of today's move, largest first", () => {
  expect(
    getVisibleMarketSids(
      makeContext({ key: "fluct", direction: "desc" }, PRICED_FAVORITES),
    ),
  ).toEqual(["2317", "0050", "2330"]);
});

test("[FAV-R8.3] sorts by price in either direction", () => {
  expect(
    getVisibleMarketSids(
      makeContext({ key: "price", direction: "desc" }, PRICED_FAVORITES),
    ),
  ).toEqual(["2330", "0050", "2317"]);
  expect(
    getVisibleMarketSids(
      makeContext({ key: "price", direction: "asc" }, PRICED_FAVORITES),
    ),
  ).toEqual(["2317", "0050", "2330"]);
});

test("[FAV-R8.4] keeps a holding without a price last when market value is reversed", () => {
  const holdings: Partial<MarketSidsContext> = {
    tab: "holding",
    stockWarehouse: {
      "2330": Array<number>(500).fill(500),
      "2317": Array<number>(1000).fill(150),
      "6789": Array<number>(100).fill(30),
    },
    sidStockInfoMap: {
      "2330": makeStockInfo("2330", "台積電", 600),
      "2317": makeStockInfo("2317", "鴻海", 200),
    },
  };
  expect(
    getVisibleMarketSids(
      makeContext({ key: "marketValue", direction: "desc" }, holdings),
    ),
  ).toEqual(["2330", "2317", "6789"]);
  expect(
    getVisibleMarketSids(
      makeContext({ key: "marketValue", direction: "asc" }, holdings),
    ),
  ).toEqual(["2317", "2330", "6789"]);
});

test("keeps stocks without a price or volume last in either direction", () => {
  const context: Partial<MarketSidsContext> = {
    favorites: ["9999", "2330", "2317"],
    sidStockInfoMap: {
      "2330": { ...makeStockInfo("2330", "台積電", 1000), quantity: 3_500_000 },
      "2317": { ...makeStockInfo("2317", "鴻海", 200), quantity: 20_000_000 },
    },
  };
  for (const key of ["price", "fluct", "volume"] as const) {
    for (const direction of ["asc", "desc"] as const) {
      expect(
        getVisibleMarketSids(makeContext({ key, direction }, context)).at(-1),
      ).toBe("9999");
    }
  }
});

test("sorts names by stroke count, and reverses them", () => {
  const names = ["鴻海", "台積電", "中華電", "聯發科", "台塑"];
  const context: Partial<MarketSidsContext> = {
    favorites: names,
    sidStockInfoMap: Object.fromEntries(
      names.map((name) => [name, makeStockInfo(name, name, 100)]),
    ),
  };
  const strokeOrder = ["中華電", "台塑", "台積電", "聯發科", "鴻海"];
  expect(
    getVisibleMarketSids(makeContext({ key: "name", direction: "asc" }, context)),
  ).toEqual(strokeOrder);
  expect(
    getVisibleMarketSids(makeContext({ key: "name", direction: "desc" }, context)),
  ).toEqual(strokeOrder.toReversed());
});

test("sorts only the stocks that match the search", () => {
  expect(
    getVisibleMarketSids(
      makeContext(
        { key: "price", direction: "asc" },
        { ...PRICED_FAVORITES, searchText: "台" },
      ),
    ),
  ).toEqual(["0050", "2330"]);
});

test("leaves the favorites list in the store unsorted", () => {
  const favorites = ["2330", "2317", "0050"];
  getVisibleMarketSids(
    makeContext({ key: "price", direction: "asc" }, { ...PRICED_FAVORITES, favorites }),
  );
  expect(favorites).toEqual(["2330", "2317", "0050"]);
});

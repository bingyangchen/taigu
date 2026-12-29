/** @vitest-environment node */

import { expect, test } from "vitest";

import { makeHoldings } from "../testing/holdings";
import { makeStockInfo } from "../testing/stockInfo";
import type { MarketSort, StockInfo, TradeRecord } from "../types";
import { addDays, getTodayDateString } from "./date";
import {
  makeDailyHistory,
  makeVisibleMarketSids,
  type MarketStocksContext,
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
  expect(makeDailyHistory(DATE_TO_CLOSE, null, 30, "2026-10-21").dates).toEqual([
    "2026-09-22",
    "2026-10-20",
    "2026-10-21",
  ]);
  expect(makeDailyHistory(DATE_TO_CLOSE, null, 365, "2026-10-21").dates).toEqual(
    Object.keys(DATE_TO_CLOSE).slice(1),
  );
});

test("[STOCK-R5.4] takes the close before the range's first point from all the closes", () => {
  expect(makeDailyHistory(DATE_TO_CLOSE, null, 30, "2026-10-21")).toEqual({
    dates: ["2026-09-22", "2026-10-20", "2026-10-21"],
    values: [20, 20.5, 23.45],
    previousValues: [19, 20, 20.5],
  });
  expect(
    makeDailyHistory(DATE_TO_CLOSE, null, 365, "2026-10-21").previousValues[0],
  ).toBe(17);
  expect(
    makeDailyHistory({ "2026-10-20": 20 }, null, 30, "2026-10-21").previousValues,
  ).toEqual([null]);
});

test("keeps every close for a range of Infinity days", () => {
  expect(makeDailyHistory(DATE_TO_CLOSE, null, Infinity, "2026-10-21")).toEqual({
    dates: Object.keys(DATE_TO_CLOSE),
    values: Object.values(DATE_TO_CLOSE),
    previousValues: [null, ...Object.values(DATE_TO_CLOSE).slice(0, -1)],
  });
});

test("has no points when the range has no closes", () => {
  expect(makeDailyHistory({ "2026-01-02": 10 }, null, 30, "2026-10-21")).toEqual({
    dates: [],
    values: [],
    previousValues: [],
  });
  expect(makeDailyHistory(undefined, null, 30, "2026-10-21").dates).toEqual([]);
});

test.each<{
  state: string;
  closes: Record<string, number> | undefined;
  values: number[];
}>([
  { state: "no closes fetched", closes: undefined, values: [] },
  { state: "no close stored", closes: {}, values: [13] },
  { state: "an earlier close", closes: { "2026-10-20": 12 }, values: [12, 13] },
  { state: "a close of its date", closes: { "2026-10-21": 12 }, values: [13] },
  { state: "a later close", closes: { "2026-10-22": 14 }, values: [14] },
])("adds the latest value to $state", ({ closes, values }) => {
  const latest = { date: "2026-10-21", value: 13 };
  expect(makeDailyHistory(closes, latest, 30, "2026-10-23").values).toEqual(values);
});

function makeStock(
  sid: string,
  name: string,
  close: number,
  fluctPrice = 0,
): StockInfo {
  return makeStockInfo({ sid, name, quantity: 0, close, fluct_price: fluctPrice });
}

function makeContext(
  sort: MarketSort,
  overrides: Partial<MarketStocksContext> = {},
): MarketStocksContext {
  return {
    tab: "favorites",
    searchText: "",
    sort,
    sidInventoryMap: {},
    sidSharesMap: {},
    favorites: [],
    sidStockInfoMap: {},
    sidTradeRecordsMap: {},
    cashDividendRecords: [],
    ...overrides,
  };
}

const PRICED_FAVORITES: Partial<MarketStocksContext> = {
  favorites: ["2330", "2317", "0050"],
  sidStockInfoMap: {
    "2330": makeStock("2330", "台積電", 1010, 10),
    "2317": makeStock("2317", "鴻海", 194, -6),
    "0050": makeStock("0050", "元大台灣50", 204, 4),
  },
};

test("[FAV-R8.1] sorts by the size of today's move, largest first", () => {
  expect(
    makeVisibleMarketSids(
      makeContext({ key: "fluct", direction: "desc" }, PRICED_FAVORITES),
    ),
  ).toEqual(["2317", "0050", "2330"]);
});

test("sorts by price in either direction", () => {
  expect(
    makeVisibleMarketSids(
      makeContext({ key: "price", direction: "desc" }, PRICED_FAVORITES),
    ),
  ).toEqual(["2330", "0050", "2317"]);
  expect(
    makeVisibleMarketSids(
      makeContext({ key: "price", direction: "asc" }, PRICED_FAVORITES),
    ),
  ).toEqual(["2317", "0050", "2330"]);
});

test("[FAV-R8.4] keeps a holding without a price last when market value is reversed", () => {
  const holdings: Partial<MarketStocksContext> = {
    tab: "holding",
    ...makeHoldings({
      "2330": [[500, 500]],
      "2317": [[1000, 150]],
      "6789": [[100, 30]],
    }),
    sidStockInfoMap: {
      "2330": makeStock("2330", "台積電", 600),
      "2317": makeStock("2317", "鴻海", 200),
    },
  };
  expect(
    makeVisibleMarketSids(
      makeContext({ key: "marketValue", direction: "desc" }, holdings),
    ),
  ).toEqual(["2330", "2317", "6789"]);
  expect(
    makeVisibleMarketSids(
      makeContext({ key: "marketValue", direction: "asc" }, holdings),
    ),
  ).toEqual(["2317", "2330", "6789"]);
});

test("[FAV-R8.6] keeps a delisted holding last by the change in either direction", () => {
  const holdings: Partial<MarketStocksContext> = {
    tab: "holding",
    ...makeHoldings({
      "2330": [[1000, 500]],
      "2317": [[1000, 150]],
      "2888": [[1000, 10]],
    }),
    sidStockInfoMap: {
      "2330": makeStock("2330", "台積電", 606, 6),
      "2317": makeStock("2317", "鴻海", 196, -4),
      // +9% on its last trading day.
      "2888": { ...makeStock("2888", "新光金", 10.9, 0.9), is_delisted: true },
    },
  };
  expect(
    makeVisibleMarketSids(makeContext({ key: "fluct", direction: "desc" }, holdings)),
  ).toEqual(["2317", "2330", "2888"]);
  expect(
    makeVisibleMarketSids(makeContext({ key: "fluct", direction: "asc" }, holdings)),
  ).toEqual(["2330", "2317", "2888"]);
});

// Two buys a year ago, since a stock needs at least two trade records for a return rate.
function makeYearOldBuys(sid: string, shares: number, price: number): TradeRecord[] {
  const dealTime = addDays(getTodayDateString(), -365);
  return [1, 2].map((id) => ({
    id,
    deal_time: dealTime,
    sid,
    company_name: sid,
    deal_price: price,
    deal_quantity: shares / 2,
    handling_fee: 0,
  }));
}

test("sorts holdings by their annualized returns", () => {
  // 2317 is worth more, so the order differs from the default sort by market value.
  const holdings: Partial<MarketStocksContext> = {
    tab: "holding",
    ...makeHoldings({ "2330": [[1000, 500]], "2317": [[10000, 200]] }),
    sidTradeRecordsMap: {
      "2330": makeYearOldBuys("2330", 1000, 500),
      "2317": makeYearOldBuys("2317", 10000, 200),
    },
    sidStockInfoMap: {
      "2330": makeStock("2330", "台積電", 600),
      "2317": makeStock("2317", "鴻海", 190),
    },
  };
  expect(
    makeVisibleMarketSids(makeContext({ key: "xirr", direction: "desc" }, holdings)),
  ).toEqual(["2330", "2317"]);
  expect(
    makeVisibleMarketSids(makeContext({ key: "xirr", direction: "asc" }, holdings)),
  ).toEqual(["2317", "2330"]);
});

test("keeps stocks without a price or volume last in either direction", () => {
  const context: Partial<MarketStocksContext> = {
    favorites: ["9999", "2330", "2317"],
    sidStockInfoMap: {
      "2330": { ...makeStock("2330", "台積電", 1000), quantity: 3_500_000 },
      "2317": { ...makeStock("2317", "鴻海", 200), quantity: 20_000_000 },
    },
  };
  for (const key of ["price", "fluct", "volume"] as const) {
    for (const direction of ["asc", "desc"] as const) {
      expect(
        makeVisibleMarketSids(makeContext({ key, direction }, context)).at(-1),
      ).toBe("9999");
    }
  }
});

test("sorts names by stroke count, and reverses them", () => {
  const names = ["鴻海", "台積電", "中華電", "聯發科", "台塑"];
  const context: Partial<MarketStocksContext> = {
    favorites: names,
    sidStockInfoMap: Object.fromEntries(
      names.map((name) => [name, makeStock(name, name, 100)]),
    ),
  };
  const strokeOrder = ["中華電", "台塑", "台積電", "聯發科", "鴻海"];
  expect(
    makeVisibleMarketSids(makeContext({ key: "name", direction: "asc" }, context)),
  ).toEqual(strokeOrder);
  expect(
    makeVisibleMarketSids(makeContext({ key: "name", direction: "desc" }, context)),
  ).toEqual(strokeOrder.toReversed());
});

test("sorts only the stocks that match the search", () => {
  expect(
    makeVisibleMarketSids(
      makeContext(
        { key: "price", direction: "asc" },
        { ...PRICED_FAVORITES, searchText: "台" },
      ),
    ),
  ).toEqual(["0050", "2330"]);
});

test("leaves the favorites list in the store unsorted", () => {
  const favorites = ["2330", "2317", "0050"];
  makeVisibleMarketSids(
    makeContext({ key: "price", direction: "asc" }, { ...PRICED_FAVORITES, favorites }),
  );
  expect(favorites).toEqual(["2330", "2317", "0050"]);
});

test("sorts a stock whose change has no percent last, as one without a price", () => {
  const favorites: Partial<MarketStocksContext> = {
    favorites: ["1101", "2330", "2317"],
    sidStockInfoMap: {
      // Newly listed: the whole price is the day's change, so there is no previous close.
      "1101": makeStock("1101", "台泥", 30, 30),
      "2330": makeStock("2330", "台積電", 1010, 10),
      "2317": makeStock("2317", "鴻海", 194, -6),
    },
  };
  for (const direction of ["desc", "asc"] as const) {
    expect(
      makeVisibleMarketSids(makeContext({ key: "fluct", direction }, favorites)).at(-1),
    ).toBe("1101");
  }
});

test("gives a stock without a price no volume, so it sorts last by volume", () => {
  const favorites: Partial<MarketStocksContext> = {
    favorites: ["2454", "2330"],
    sidStockInfoMap: {
      "2454": { ...makeStock("2454", "聯發科", 0), quantity: 5_000_000 },
      "2330": { ...makeStock("2330", "台積電", 1010), quantity: 1_000_000 },
    },
  };
  expect(
    makeVisibleMarketSids(makeContext({ key: "volume", direction: "desc" }, favorites)),
  ).toEqual(["2330", "2454"]);
});

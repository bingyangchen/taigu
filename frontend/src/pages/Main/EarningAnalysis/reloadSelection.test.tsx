import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { reloadApp } from "../../../testing/appEnvironment";
import { stubFetch } from "../../../testing/fetch";
import { getCurrentPath } from "../../../testing/router";
import { DESKTOP, mockViewport } from "../../../testing/viewport";
import { computeTradeRecordState } from "../../../testing/worker";
import type {
  CashDividendRecord,
  ComputedTradeRecordState,
  TradeRecord,
} from "../../../types";

vi.mock(
  "../../../components/HistoricalPriceLineChart/HistoricalPriceLineChart",
  () => ({ default: () => null }),
);
vi.mock("../../../components/StockIntradayLineChart/StockIntradayLineChart", () => ({
  default: () => null,
}));

const user = userEvent.setup();

// PERF-R18.1: one stock sold over two years, with a dividend in each.
const TRADES: TradeRecord[] = [
  [1, "2024-03-01", 1000, 100],
  [2, "2025-06-02", -400, 120],
  [3, "2026-02-02", -600, 90],
].map(([id, date, shares, price]) => ({
  id: id as number,
  deal_time: date as string,
  sid: "2330",
  company_name: "台積電",
  deal_price: price as number,
  deal_quantity: shares as number,
  handling_fee: 0,
}));
const DIVIDENDS: CashDividendRecord[] = [
  {
    id: 1,
    deal_time: "2025-07-10",
    sid: "2330",
    company_name: "台積電",
    cash_dividend: 1000,
  },
  {
    id: 2,
    deal_time: "2026-01-01",
    sid: "2330",
    company_name: "台積電",
    cash_dividend: 500,
  },
];

/**
 * Stands in for `Worker`, which jsdom lacks: the trade records worker answers with
 * `tradeRecordState`, and the inventory histogram worker with no prices.
 */
function stubWorkers(tradeRecordState: ComputedTradeRecordState): void {
  vi.stubGlobal(
    "Worker",
    class {
      public onmessage: ((event: { data: unknown }) => void) | null = null;
      public constructor(private readonly url: URL) {}
      public postMessage(): void {
        const isTradeRecordWorker = this.url.pathname.includes("tradeRecordWorker");
        queueMicrotask(() =>
          this.onmessage?.({ data: isTradeRecordWorker ? tradeRecordState : [] }),
        );
      }
      public terminate(): void {}
    },
  );
}

beforeEach(async () => {
  // PERF-R18.1 takes place in 2026.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-08-03T04:00:00Z") });
  mockViewport(DESKTOP);
  stubWorkers(await computeTradeRecordState(TRADES));
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "market/market-index", {
    body: { date: null, dates: { tse: null, otc: null }, tse: {}, otc: {} },
  });
  backend.on("get", "trade-records", {
    body: { last_revision: 3, updates: TRADES, deletes: [], is_full_snapshot: true },
  });
  backend.on("get", "cash-dividends", { body: { data: DIVIDENDS } });
  for (const endpoint of ["favorites", "trade-plans", "handling-fee/discount"]) {
    backend.on("get", endpoint, { body: { data: [] } });
  }
  backend.on("get", "market/current-stock-info", { body: {} });
  backend.on("get", "market/company-names", { body: { "2330": "台積電" } });
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

const pressedYears = (): string[] =>
  screen
    .queryAllByRole("button", { name: /^\d{4} 年/ })
    .filter((column) => column.getAttribute("aria-pressed") === "true")
    .map((column) => column.dataset.year ?? "");

test("[PERF-R14.3] a reload on the stock page drops the kept kind and year", async () => {
  renderApp("/");
  await user.click(await screen.findByRole("link", { name: /^實現損益/ }));
  act(() => endRipples());
  await user.click(await screen.findByRole("tab", { name: "資本利得" }));
  await user.click(screen.getByRole("button", { name: /^2025 年/ }));
  await user.click(screen.getByRole("link", { name: /^台積電/ }));
  act(() => endRipples());
  await waitFor(() => expect(getCurrentPath()).toBe("/market/2330"));

  await reloadApp();
  await user.click(await screen.findByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/earning-analysis"));
  expect(await screen.findByRole("tab", { name: "合計" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(pressedYears()).toEqual([]);
});

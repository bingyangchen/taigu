import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeAll, beforeEach, expect, type Mock, test, vi } from "vitest";

import MarketIndexSummary from "../../components/MarketIndexSummary/MarketIndexSummary";
import { changeMarketPageSubpage } from "../../redux/slices/MainPageSlice";
import { store } from "../../redux/store";
import { queryByCombinedText } from "../../testing/combinedText";
import { advanceFakeTime } from "../../testing/fakeTime";
import { mockNetworkStatus } from "../../testing/network";
import { mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import { stubWorker } from "../../testing/worker";
import type { MarketIndex, TradeRecord } from "../../types";
import Api from "../../utils/api";
import { ACCOUNT_DATA_CLEARED } from "../../utils/session";
import Main from "./Main";
import Market from "./Market/Market";
import MarketIndexDetails from "./MarketIndexDetails/MarketIndexDetails";

vi.mock("../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
vi.mock("../../storage/localDatabase", () => ({
  default: {
    prepareForAccount: vi.fn(async () => undefined),
    getTradeRecords: vi.fn(async () => []),
    getTradeRecordsLastRevision: vi.fn(async () => 0),
    applyTradeRecordSyncResponse: vi.fn(async () => [HOLDING]),
    getMarketIndexHistoricalPrices: vi.fn(async () => ({
      prices: {},
      lastRevision: 0,
    })),
    applyMarketIndexHistoricalPricesSyncResponse: vi.fn(async () => undefined),
  },
}));
vi.mock("../../components/MarketIndexLineChart/MarketIndexLineChart", () => ({
  default: () => null,
}));
vi.mock(
  "../../components/MarketIndexIntradayLineChart/MarketIndexIntradayLineChart",
  () => ({ default: () => null }),
);
vi.mock(
  "../../components/MarketIndexHistoricalLineChart/MarketIndexHistoricalLineChart",
  () => ({ default: () => null }),
);

const HOLDING: TradeRecord = {
  id: 1,
  deal_time: "2026-01-05",
  sid: "2330",
  company_name: "台積電",
  deal_price: 1000,
  deal_quantity: 1000,
  handling_fee: 1425,
};
const STANDARD_PLAN = { plan: "standard", market_refresh_interval_seconds: 30 };
const FREE_PLAN = { plan: "free", market_refresh_interval_seconds: 600 };

// Tuesday 2026-12-01 is a trading day; Taiwan time is UTC+8.
const TODAY = "2026-12-01";
const AT_10_00 = new Date("2026-12-01T02:00:00Z");

const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const sendRequest = Api.sendRequest as Mock;
let subscription: object;
let favorites: string[];
let hasHolding: boolean;
let indexDate: string;
let failingEndpoint: string | null;
let stockClose: number;
let cachedEndpoint: string | null;

function makeQuotes(): MarketIndex {
  return {
    date: indexDate,
    dates: { tse: indexDate, otc: indexDate },
    tse: { 0: 23010, 60: 23100.5, yesterday_price: 23000, last_fluct_price: 100.5 },
    otc: { 0: 249, 60: 252.5, yesterday_price: 250, last_fluct_price: 2.5 },
  };
}

function countRequests(prefix: string): number {
  return sendRequest.mock.calls.filter(([endpoint]) => endpoint.startsWith(prefix))
    .length;
}

async function renderPage(path: "/" | "/market" | "/market-index"): Promise<void> {
  mockViewport(PHONE_PORTRAIT);
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<Main />}>
            <Route index element={<MarketIndexSummary />} />
            <Route path="market" element={<Market />} />
            <Route path="market-index" element={<MarketIndexDetails />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
  await advanceFakeTime(0);
}

// The light's text is split between its visible 「盤中」 and the part only screen
// readers get, so it is matched by the whole text of the element.
const queryLight = (subject: "指數" | "價格", interval = "30 秒"): HTMLElement | null =>
  queryByCombinedText(`盤中，${subject}每 ${interval}更新`);

function expectBesideMarketTabs(light: HTMLElement | null): void {
  expect(light?.parentElement).toContainElement(
    screen.getByRole("tablist", { name: "市場資料分類" }),
  );
}

function expectBesideIndexCardTitle(light: HTMLElement | null): void {
  const title = screen.getByRole("heading", { name: "大盤指數" });
  expect(light).not.toBeNull();
  expect(light?.parentElement).toBe(title.parentElement);
}

function getDot(light: HTMLElement | null): Element | null {
  return light?.querySelector('[aria-hidden="true"]') ?? null;
}

beforeAll(() => {
  // jsdom has no Worker; only the holdings matter to these tests.
  stubWorker(() => ({
    tradeRecords: hasHolding ? [HOLDING] : [],
    sidTradeRecordsMap: hasHolding ? { "2330": [HOLDING] } : {},
    stockWarehouse: hasHolding ? { "2330": Array(1000).fill(1000) } : {},
    sidCashInvestedMap: hasHolding ? { "2330": 1_000_000 } : {},
    sidHandlingFeeMap: hasHolding ? { "2330": 1425 } : {},
    sidGainMap: {},
    sidYearlyGainMap: {},
    totalCashInvested: hasHolding ? 1_000_000 : 0,
    grossHandlingFee: hasHolding ? 1425 : 0,
    cashInvestedChartData: [],
    tradeVolumeChartData: [],
    averageCashInvested: 0,
  }));
  const toastRoot = document.createElement("div");
  toastRoot.id = "toast-root";
  document.body.append(toastRoot);
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(AT_10_00);
  mockNetworkStatus().setOnline(true);
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  subscription = STANDARD_PLAN;
  favorites = [];
  hasHolding = true;
  indexDate = TODAY;
  failingEndpoint = null;
  cachedEndpoint = null;
  stockClose = 100;
  sendRequest.mockReset().mockImplementation(async (endpoint: string, ...rest) => {
    if (failingEndpoint && endpoint.startsWith(failingEndpoint)) {
      throw new TypeError("Failed to fetch");
    }
    if (cachedEndpoint && endpoint.startsWith(cachedEndpoint)) {
      rest[2]?.onCacheFallback?.();
    }
    if (endpoint === "account/me") {
      return { id: "1", email: "a@example.com", username: "A", subscription };
    }
    if (endpoint === "trade-records") return { records: hasHolding ? [HOLDING] : [] };
    if (endpoint === "favorites") return { data: favorites };
    if (endpoint.startsWith("market/current-stock-info")) {
      const sids = new URLSearchParams(endpoint.split("?")[1]).get("sids") ?? "";
      return Object.fromEntries(
        sids
          .split(",")
          .filter(Boolean)
          .map((sid) => [sid, { sid, name: sid, close: stockClose, fluct_price: 1 }]),
      );
    }
    if (endpoint === "market/market-index") return makeQuotes();
    return { data: [] };
  });
});

test("[MKT-R24.1] lights both the index card and the market tabs during the session", async () => {
  await renderPage("/");
  expect(getDot(queryLight("指數"))).toHaveClass(/breathing/);
  cleanup();

  await renderPage("/market");
  expect(screen.getByRole("heading", { name: "持股" })).toBeInTheDocument();
  expectBesideMarketTabs(queryLight("價格"));
  expect(getDot(queryLight("價格"))).toHaveClass(/breathing/);
});

test("[MKT-R24.2] turns the light off at 13:30 without another fetch", async () => {
  subscription = FREE_PLAN;
  vi.setSystemTime(new Date("2026-12-01T05:25:00Z"));
  await renderPage("/");
  const indexRequests = countRequests("market/market-index");

  await advanceFakeTime(4 * 60_000);
  const light = queryLight("指數", "10 分鐘");
  expect(light).toBeInTheDocument();
  expect(getDot(light)).not.toHaveClass(/breathing/);

  await advanceFakeTime(60_000);
  expect(queryLight("指數", "10 分鐘")).not.toBeInTheDocument();
  expect(countRequests("market/market-index")).toBe(indexRequests);
});

test("[MKT-R13.8] shows only the light on the index card during the session", async () => {
  // Free refreshes every 10 minutes, so the 3.5 hours re-render the page 21 times,
  // not the 420 times of Standard's 30 seconds, which took over 5 s on a busy machine.
  subscription = FREE_PLAN;
  await renderPage("/");
  expectBesideIndexCardTitle(queryLight("指數", "10 分鐘"));
  expect(screen.queryByText(/行情日期/)).not.toBeInTheDocument();

  await advanceFakeTime(3.5 * 60 * 60_000);
  expect(queryLight("指數", "10 分鐘")).not.toBeInTheDocument();
  expect(screen.getByText("行情日期 2026/12/01")).toBeInTheDocument();
});

test("[MKT-R24.3] keeps the light off on a holiday", async () => {
  // Monday 2026-11-30 is a holiday; the latest TAIEX quote is last Friday's.
  vi.setSystemTime(new Date("2026-11-30T02:00:00Z"));
  indexDate = "2026-11-27";
  await renderPage("/");
  expect(screen.getByText("加權指數")).toBeInTheDocument();
  expect(queryLight("指數")).not.toBeInTheDocument();
});

test("[MKT-R24.4] turns the light off after a failed refresh and on after the next success", async () => {
  await renderPage("/");
  expect(queryLight("指數")).toBeInTheDocument();

  failingEndpoint = "market/market-index";
  await advanceFakeTime(30_000);
  expect(queryLight("指數")).not.toBeInTheDocument();

  failingEndpoint = null;
  await advanceFakeTime(30_000);
  expect(queryLight("指數")).toBeInTheDocument();
});

test("[MKT-R24.5] treats a cached index response as a failure", async () => {
  await renderPage("/");
  expect(queryLight("指數")).toBeInTheDocument();

  cachedEndpoint = "market/market-index";
  await advanceFakeTime(30_000);
  expect(screen.getByText("23,100.5")).toBeInTheDocument();
  expect(queryLight("指數")).not.toBeInTheDocument();
});

test("[MKT-R24.6] lights each place by its own prices", async () => {
  favorites = ["2454"];
  await renderPage("/market");
  expect(queryLight("價格")).toBeInTheDocument();

  failingEndpoint = "market/current-stock-info?sids=2330";
  await advanceFakeTime(30_000);
  expect(store.getState().stockInfo.marketIndexRealtimeStatus).toBe("ready");
  expect(queryLight("價格")).not.toBeInTheDocument();

  await user.click(screen.getByRole("tab", { name: "關注" }));
  await advanceFakeTime(0);
  expect(screen.getByRole("heading", { name: "關注" })).toBeInTheDocument();
  expectBesideMarketTabs(queryLight("價格"));
});

test("[HOLD-R5.2] keeps the last holding price without a failure notice", async () => {
  stockClose = 600;
  mockViewport(PHONE_PORTRAIT);
  await renderPage("/market");
  expect(screen.getByText("600")).toBeInTheDocument();

  failingEndpoint = "market/current-stock-info?sids=2330";
  stockClose = 610;
  const requestsBefore = countRequests(failingEndpoint);
  await advanceFakeTime(30_000);

  expect(countRequests(failingEndpoint)).toBeGreaterThan(requestsBefore);
  expect(screen.getByText("600")).toBeInTheDocument();
  expect(screen.queryByText("610")).not.toBeInTheDocument();
  expect(screen.queryByText("更新失敗")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /重新整理/ })).not.toBeInTheDocument();
});

test("[MKT-R24.7] keeps the light off on an empty 關注 tab", async () => {
  store.dispatch(changeMarketPageSubpage("favorites"));
  await renderPage("/market");
  expect(store.getState().stockInfo.marketIndexRealtimeStatus).toBe("ready");
  expect(screen.getByRole("heading", { name: "關注" })).toBeInTheDocument();
  expect(queryLight("價格")).not.toBeInTheDocument();
});

test("[MKT-R24.8] keeps the light off on the 持股 tab without holdings", async () => {
  hasHolding = false;
  await renderPage("/market");
  expect(store.getState().stockInfo.holdingPriceStatus).toBe("ready");
  expect(store.getState().stockInfo.marketIndexRealtimeStatus).toBe("ready");
  expect(screen.getByRole("heading", { name: "持股" })).toBeInTheDocument();
  expect(queryLight("價格")).not.toBeInTheDocument();
});

test("[MKT-R24.9] lights the index page on every range", async () => {
  await renderPage("/market-index");
  const header = screen.getByRole("heading", { name: "大盤指數" }).closest("header");
  expect(header).not.toBeNull();
  expect(within(header as HTMLElement).getByText("盤中")).toBeInTheDocument();

  await user.click(screen.getByRole("tab", { name: /^1M/ }));
  expect(screen.getByRole("tab", { name: /^1M/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(queryLight("指數")).toBeInTheDocument();
});

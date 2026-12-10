import { configureStore } from "@reduxjs/toolkit";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { matchRoutes, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import MarketIndexSummary from "../../../components/MarketIndexSummary/MarketIndexSummary";
import mainPage from "../../../redux/slices/MainPageSlice";
import stockInfo, {
  fetchMarketIndexHistoricalPrices,
  fetchRealtimeMarketIndex,
} from "../../../redux/slices/StockInfoSlice";
import router from "../../../router";
import LocalDatabase from "../../../storage/localDatabase";
import { endRipples } from "../../../testing/animation";
import { DESKTOP, mockViewport } from "../../../testing/viewport";
import type {
  MarketId,
  MarketIndex,
  MarketIndexHistoricalPricesSyncResponse,
} from "../../../types";
import Api from "../../../utils/api";
import MarketIndexDetails from "./MarketIndexDetails";

const user = userEvent.setup();

vi.mock("../../../utils/api", () => ({
  ApiError: class extends Error {
    public readonly status: number;

    public constructor(_payload: object, status: number) {
      super();
      this.status = status;
    }
  },
  default: { sendRequest: vi.fn() },
}));
vi.mock("../../../redux/slices/TradeRecordSlice", () => ({ default: () => ({}) }));
vi.mock("../Details/Details", () => ({ default: () => null }));
vi.mock("../../../storage/localDatabase");
vi.mock("../../../components/MarketIndexLineChart/MarketIndexLineChart", () => ({
  default: ({ data }: { data: [number, number][] }) => (
    <span data-testid="sparkline">{JSON.stringify(data)}</span>
  ),
}));
vi.mock("../../../components", async () => ({
  SegmentedControl: (
    await vi.importActual<
      typeof import("../../../components/SegmentedControl/SegmentedControl")
    >("../../../components/SegmentedControl/SegmentedControl")
  ).default,
  PageHeader: (
    await vi.importActual<typeof import("../../../components/PageHeader/PageHeader")>(
      "../../../components/PageHeader/PageHeader",
    )
  ).default,
  Skeleton: () => null,
  SpeedDial: () => null,
  MarketIndexIntradayLineChart: ({
    label,
    data,
  }: {
    label: string;
    data: [number, number][];
  }) => <div aria-label={label}>{JSON.stringify(data)}</div>,
  MarketIndexHistoricalLineChart: ({
    label,
    dates,
    values,
  }: {
    label: string;
    dates: string[];
    values: number[];
  }) => (
    <div aria-label={label}>
      {JSON.stringify(dates.map((date, index) => [date, values[index]]))}
    </div>
  ),
}));

const today = "2026-11-24";
const yesterday = "2026-11-23";
const quotes: MarketIndex = {
  date: today,
  dates: { tse: today, otc: today },
  tse: { 0: 23010, 90: 23100.5, yesterday_price: 23000, last_fluct_price: 100.5 },
  otc: { 0: 249, 90: 252.5, yesterday_price: 250, last_fluct_price: 2.5 },
};

// mockQuotes fills in last_revision when a test leaves it out.
type History = Pick<MarketIndexHistoricalPricesSyncResponse, "data"> &
  Partial<Pick<MarketIndexHistoricalPricesSyncResponse, "last_revision">>;

const sendRequest = vi.mocked(Api.sendRequest);
const readHistoryCache = vi.mocked(LocalDatabase.getMarketIndexHistoricalPrices);
const writeHistoryCache = vi.mocked(
  LocalDatabase.applyMarketIndexHistoricalPricesSyncResponse,
);

function mockQuotes(
  intraday: MarketIndex | Error = quotes,
  getHistory: (market: MarketId) => History | Promise<History> = () => ({ data: [] }),
) {
  sendRequest.mockImplementation(async (endpoint) => {
    if (endpoint === "market/market-index") {
      if (intraday instanceof Error) throw intraday;
      return intraday;
    }
    const market = new URLSearchParams(endpoint.split("?")[1]).get("market");
    if (market !== "tse" && market !== "otc") throw new Error(endpoint);
    return { last_revision: 0, ...(await getHistory(market)) };
  });
}

function makeStore() {
  return configureStore({ reducer: { mainPage, stockInfo } });
}

async function showPage({
  fromDashboard = false,
  intraday = quotes,
  getHistory,
}: {
  fromDashboard?: boolean;
  intraday?: MarketIndex | Error;
  getHistory?: (market: MarketId) => History | Promise<History>;
} = {}) {
  mockQuotes(intraday, getHistory);
  const testStore = makeStore();
  await testStore.dispatch(fetchRealtimeMarketIndex());
  await act(async () => {
    render(
      <Provider store={testStore}>
        <MemoryRouter initialEntries={[fromDashboard ? "/" : "/market-index"]}>
          <Routes>
            <Route path="/" element={<MarketIndexSummary />} />
            <Route path="/market-index" element={<MarketIndexDetails />} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    );
  });
  return testStore;
}

// The card opens the details page once its ripple ends.
async function openDetailsFromCard(target: HTMLElement) {
  fireEvent.click(target);
  endRipples();
  await screen.findByRole("tab", { name: "今日" });
}

async function selectOneMonth() {
  await user.click(screen.getByRole("tab", { name: /^1M/ }));
}

function getHistoryPoints(market: "加權指數" | "櫃買指數"): [string, number][] {
  return JSON.parse(
    screen.getByLabelText(`${market}歷史走勢（點）`).textContent ?? "[]",
  );
}

beforeEach(() => {
  // The ranges count days up to today, so today is the quotes' date, after the close.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${today}T14:00:00+08:00`) });
  vi.resetAllMocks();
  mockViewport(DESKTOP);
  readHistoryCache.mockResolvedValue({ prices: {}, lastRevision: 0 });
  writeHistoryCache.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

test("[MKT-R13.1] shares the last trading date and keeps both intraday summaries", async () => {
  await showPage({
    fromDashboard: true,
    intraday: {
      ...quotes,
      dates: { tse: "2026-11-20", otc: "2026-11-20" },
      tse: { 0: 22990, 270: 22880, yesterday_price: 23000, last_fluct_price: -120 },
    },
  });
  expect(screen.getAllByText("行情日期 2026/11/20")).toHaveLength(1);
  expect(screen.getByText("22,880")).toBeVisible();
  expect(screen.getByText("▼120 (0.52%)")).toBeVisible();
  expect(screen.getAllByTestId("sparkline")).toHaveLength(2);
  expect(screen.getAllByTestId("sparkline")[0]).toHaveTextContent("[270,22880]");
  expect(screen.getAllByTestId("sparkline")[1]).toHaveTextContent("[90,252.5]");
});

test("[MKT-R13.3] shows a loading card until the first quote arrives", async () => {
  sendRequest.mockReturnValue(new Promise(() => {}));
  const testStore = makeStore();
  void testStore.dispatch(fetchRealtimeMarketIndex());
  render(
    <Provider store={testStore}>
      <MemoryRouter>
        <MarketIndexSummary />
      </MemoryRouter>
    </Provider>,
  );
  expect(screen.getByText("正在載入行情")).toBeVisible();
  expect(screen.queryByText("--")).not.toBeInTheDocument();
});

test("[MKT-R13.4] shows neither loading nor a failure without quotes", async () => {
  await showPage({
    fromDashboard: true,
    intraday: { ...quotes, dates: { tse: null, otc: null }, tse: {}, otc: {} },
  });
  expect(screen.queryByText("正在載入行情")).not.toBeInTheDocument();
  expect(screen.queryByText("行情載入失敗")).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: /大盤指數/ })).toHaveAttribute(
    "href",
    "/market-index",
  );
});

test("[MKT-R13.5] keeps both summaries without a failure notice when an update fails", async () => {
  const testStore = await showPage({ fromDashboard: true });
  sendRequest.mockRejectedValueOnce(new Error("offline"));
  await act(async () => {
    await testStore.dispatch(fetchRealtimeMarketIndex());
  });
  expect(testStore.getState().stockInfo.marketIndexRealtimeStatus).toBe("failed");
  expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
  expect(screen.getByText("23,100.5")).toBeVisible();
  expect(screen.getByText("252.5")).toBeVisible();
  expect(screen.getAllByTestId("sparkline")).toHaveLength(2);
});

test("[MKT-R13.7] shows cached quotes without a failure notice when the first read fails", async () => {
  mockQuotes();
  sendRequest.mockImplementationOnce(async (_endpoint, _method, _body, options) => {
    options?.onCacheFallback?.();
    return quotes;
  });
  const testStore = makeStore();
  await testStore.dispatch(fetchRealtimeMarketIndex());
  render(
    <Provider store={testStore}>
      <MemoryRouter>
        <MarketIndexSummary />
      </MemoryRouter>
    </Provider>,
  );
  expect(testStore.getState().stockInfo.marketIndexRealtimeStatus).toBe("failed");
  expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
  expect(screen.getByText("23,100.5")).toBeVisible();
  expect(screen.getByText("252.5")).toBeVisible();
  expect(screen.getAllByTestId("sparkline")).toHaveLength(2);
});

test("[MKT-R13.6] shows a failed first read", async () => {
  await showPage({ fromDashboard: true, intraday: new Error("offline") });
  expect(screen.getByText("行情載入失敗")).toBeVisible();
  expect(screen.getByRole("link", { name: /大盤指數/ })).toHaveAttribute(
    "href",
    "/market-index",
  );
});

test("[MKT-R13.2] all card content belongs to one keyboard-operable link", async () => {
  await showPage({ fromDashboard: true });
  const link = screen.getByRole("link", { name: /大盤指數/ });
  expect(screen.getAllByRole("link")).toEqual([link]);
  expect(link).toHaveAttribute("href", "/market-index");
  for (const text of ["大盤指數", "加權指數", "櫃買指數"]) {
    expect(link).toContainElement(screen.getByText(text));
  }
  await user.tab();
  expect(link).toHaveFocus();
  await user.keyboard("{Enter}");
  endRipples();
  expect(
    await screen.findByRole("heading", { level: 1, name: "大盤指數" }),
  ).toBeVisible();
});

/**
 * The card delays its own navigation for the ripple, so it must leave a click that
 * opens a new tab or window to the browser.
 */
test("leaves a modified click on the card to the browser and opens the page after a plain click's ripple", async () => {
  await showPage({ fromDashboard: true });
  const link = screen.getByRole("link", { name: /大盤指數/ });

  // Records whether each click reaches the browser, then cancels it, since jsdom
  // cannot open another document.
  const reachesBrowser: boolean[] = [];
  const recordAndCancel = (e: Event) => {
    reachesBrowser.push(!e.defaultPrevented);
    e.preventDefault();
  };
  document.addEventListener("click", recordAndCancel);
  for (const modifier of ["metaKey", "ctrlKey", "shiftKey", "altKey"] as const) {
    fireEvent.click(link, { [modifier]: true });
  }
  expect(reachesBrowser).toEqual([true, true, true, true]);

  // The card starts no ripple of its own, so the page itself stays on the dashboard.
  expect(document.querySelector("[data-ripple]")).not.toBeInTheDocument();
  endRipples();
  expect(screen.queryByRole("tab", { name: "今日" })).not.toBeInTheDocument();

  // A plain click stays the card's, which opens the page once its ripple ends.
  fireEvent.click(link);
  document.removeEventListener("click", recordAndCancel);
  expect(reachesBrowser).toEqual([true, true, true, true, false]);
  expect(screen.queryByRole("tab", { name: "今日" })).not.toBeInTheDocument();
  endRipples();
  expect(await screen.findByRole("tab", { name: "今日" })).toBeInTheDocument();
});

test("opens the details page at once from the card with reduced motion", async () => {
  mockViewport({ ...DESKTOP, prefersReducedMotion: true });
  await showPage({ fromDashboard: true });
  fireEvent.click(screen.getByRole("link", { name: /大盤指數/ }));
  expect(screen.getByRole("tab", { name: "今日" })).toBeInTheDocument();
});

test("[MKT-R14.1] opens both intraday charts and starts both historical queries", async () => {
  await showPage({ fromDashboard: true });
  await openDetailsFromCard(screen.getByText("櫃買指數"));
  expect(screen.getByRole("tab", { name: "今日" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(screen.getByText("行情日期 2026/11/24")).toBeVisible();
  expect(screen.getByText("23,100.5")).toBeVisible();
  expect(screen.getByText("▲100.5 (0.44%)")).toBeVisible();
  expect(screen.getByLabelText("加權指數今日走勢（點）")).toHaveTextContent(
    "[[0,23010],[90,23100.5]]",
  );
  expect(screen.getByLabelText("櫃買指數今日走勢（點）")).toBeVisible();
  await waitFor(() => {
    const endpoints = sendRequest.mock.calls.map(([endpoint]) => endpoint);
    expect(endpoints).toContain(
      "market/market-index-historical-prices?market=tse&since_revision=0",
    );
    expect(endpoints).toContain(
      "market/market-index-historical-prices?market=otc&since_revision=0",
    );
  });
});

test("[MKT-R14.2] opens both charts on a direct visit and returns to the dashboard", async () => {
  await showPage();

  expect(screen.getByLabelText("加權指數今日走勢（點）")).toBeVisible();
  expect(screen.getByLabelText("櫃買指數今日走勢（點）")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "回儀表板" }));
  expect(screen.getByRole("link", { name: /大盤指數/ })).toBeVisible();
});

test.each(["/market-index/tse", "/market-index/otc"])(
  "[MKT-R14.13] uses the not-found route for %s",
  (path) => {
    expect(matchRoutes(router.routes, path)?.at(-1)?.route.path).toBe("*");
  },
);

test("[MKT-R14.5] a slow OTC query does not hold back the TSE chart", async () => {
  let finishOtc: (value: History) => void = () => {};
  const pending = new Promise<History>((resolve) => {
    finishOtc = resolve;
  });
  await showPage({
    getHistory: (market) =>
      market === "otc" ? pending : { data: [{ date: yesterday, price: 23000 }] },
  });
  await selectOneMonth();
  expect(await screen.findByLabelText("加權指數歷史走勢（點）")).toBeVisible();
  expect(screen.getByText("正在載入歷史走勢")).toBeVisible();
  expect(screen.queryByLabelText("櫃買指數歷史走勢（點）")).not.toBeInTheDocument();
  await act(async () => finishOtc({ data: [{ date: yesterday, price: 250 }] }));
  expect(screen.getByLabelText("櫃買指數歷史走勢（點）")).toBeVisible();
});

test("[MKT-R14.6] preserves the quote when the historical chart has no dated points", async () => {
  await showPage({ intraday: { ...quotes, dates: { tse: today, otc: null } } });
  await selectOneMonth();
  const otc = within(screen.getByRole("region", { name: "櫃買指數" }));
  expect(await otc.findByText("目前沒有歷史走勢")).toBeVisible();
  expect(otc.getByText("252.5")).toBeVisible();
  expect(otc.getByText("行情日期不明")).toBeVisible();
  expect(screen.getByLabelText("加權指數歷史走勢（點）")).toBeVisible();
});

test("[MKT-R14.7] retries only the failed market without replacing the other chart", async () => {
  let otcRequests = 0;
  await showPage({
    getHistory: (market) => {
      if (market === "otc" && ++otcRequests === 1) throw new Error("offline");
      return { data: [{ date: yesterday, price: market === "tse" ? 23000 : 250 }] };
    },
  });
  await selectOneMonth();
  const retry = await screen.findByRole("button", { name: "重試" });
  const tseChart = await screen.findByLabelText("加權指數歷史走勢（點）");
  fireEvent.click(retry);
  expect(await screen.findByLabelText("櫃買指數歷史走勢（點）")).toBeVisible();
  expect(otcRequests).toBe(2);
  expect(screen.getByLabelText("加權指數歷史走勢（點）")).toBe(tseChart);
  expect(
    sendRequest.mock.calls.filter(([endpoint]) => endpoint.includes("market=tse")),
  ).toHaveLength(1);
});

test("[MKT-R14.8] keeps cached historical points without a notice when the update fails", async () => {
  readHistoryCache.mockImplementation(async (market) => ({
    prices: market === "otc" ? { [yesterday]: 251 } : {},
    lastRevision: 0,
  }));
  const testStore = await showPage({
    getHistory: (market) => {
      if (market === "otc") throw new Error("offline");
      return { data: [] };
    },
  });
  await selectOneMonth();
  await waitFor(() =>
    expect(testStore.getState().stockInfo.marketIndexHistoricalStatus.otc).toBe(
      "failed",
    ),
  );
  expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
  expect(getHistoryPoints("櫃買指數")).toEqual([
    [yesterday, 251],
    [today, 252.5],
  ]);
});

test("preserves newer intraday charts after a service worker fallback", async () => {
  const store = await showPage();
  sendRequest.mockImplementationOnce(async (_endpoint, _method, _body, options) => {
    options?.onCacheFallback?.();
    return {
      ...quotes,
      dates: { tse: yesterday, otc: null },
      tse: { 90: 22000 },
      otc: {},
    };
  });
  await act(async () => {
    await store.dispatch(fetchRealtimeMarketIndex());
  });

  expect(screen.getByText("行情日期 2026/11/24")).toBeVisible();
  expect(screen.getByLabelText("加權指數今日走勢（點）")).toHaveTextContent("23100.5");
  expect(screen.getByLabelText("櫃買指數今日走勢（點）")).toHaveTextContent("252.5");
  expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
});

test("uses a newer fallback point per index during repeated slow responses", async () => {
  const store = await showPage();
  sendRequest.mockImplementationOnce(async (_endpoint, _method, _body, options) => {
    options?.onCacheFallback?.();
    return {
      ...quotes,
      dates: { tse: today, otc: yesterday },
      tse: { ...quotes.tse, 120: 23120 },
      otc: { ...quotes.otc, 120: 245 },
    };
  });
  await act(async () => {
    await store.dispatch(fetchRealtimeMarketIndex());
  });

  expect(screen.getByLabelText("加權指數今日走勢（點）")).toHaveTextContent("23120");
  expect(screen.getByLabelText("櫃買指數今日走勢（點）")).toHaveTextContent("252.5");
  expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
});

test("renders the network history when IndexedDB cannot read or write", async () => {
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    readHistoryCache.mockRejectedValue(new Error("read unavailable"));
    writeHistoryCache.mockRejectedValue(new Error("write unavailable"));
    await showPage({
      getHistory: (market) => ({
        data: [{ date: yesterday, price: market === "tse" ? 23000 : 251 }],
      }),
    });
    await selectOneMonth();
    expect(getHistoryPoints("加權指數")).toContainEqual([yesterday, 23000]);
    expect(getHistoryPoints("櫃買指數")).toContainEqual([yesterday, 251]);
  } finally {
    warning.mockRestore();
  }
});

test("preserves newer history when a later cache read succeeds", async () => {
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const earlier = "2026-11-20";
    readHistoryCache.mockImplementation(async (market) => ({
      prices: market === "tse" ? { [earlier]: 22900 } : {},
      lastRevision: 0,
    }));
    writeHistoryCache.mockRejectedValue(new Error("write unavailable"));
    const store = await showPage({
      getHistory: () => ({ data: [{ date: yesterday, price: 23000 }] }),
    });
    await selectOneMonth();
    expect(getHistoryPoints("加權指數")).toContainEqual([yesterday, 23000]);

    sendRequest.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await store.dispatch(fetchMarketIndexHistoricalPrices({ market: "tse" }));
    });

    expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
    expect(getHistoryPoints("加權指數")).toContainEqual([earlier, 22900]);
    expect(getHistoryPoints("加權指數")).toContainEqual([yesterday, 23000]);
  } finally {
    warning.mockRestore();
  }
});

test("[MKT-R14.9] presents different dates and places the OTC quote on its own date", async () => {
  await showPage({
    fromDashboard: true,
    intraday: { ...quotes, dates: { tse: today, otc: yesterday } },
    getHistory: () => ({ data: [{ date: yesterday, price: 200 }] }),
  });
  expect(screen.getByText("行情日期 2026/11/24")).toBeVisible();
  expect(screen.getByText("行情日期 2026/11/23")).toBeVisible();
  await openDetailsFromCard(screen.getByRole("link", { name: /大盤指數/ }));
  await selectOneMonth();
  expect(screen.getByText("行情日期 2026/11/24")).toBeVisible();
  expect(screen.getByText("行情日期 2026/11/23")).toBeVisible();
  await screen.findByLabelText("櫃買指數歷史走勢（點）");
  expect(getHistoryPoints("櫃買指數")).toEqual([[yesterday, 252.5]]);
});

test("[MKT-R14.10] retries the shared intraday request once", async () => {
  await showPage({ intraday: new Error("offline") });
  expect(screen.getByText("盤中行情載入失敗")).toBeVisible();
  expect(screen.queryByText("目前沒有盤中走勢")).not.toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "重試" })).toHaveLength(1);
  mockQuotes();
  fireEvent.click(screen.getByRole("button", { name: "重試" }));
  expect(await screen.findByLabelText("加權指數今日走勢（點）")).toBeVisible();
  expect(screen.getByLabelText("櫃買指數今日走勢（點）")).toBeVisible();
  expect(
    sendRequest.mock.calls.filter(([endpoint]) => endpoint === "market/market-index"),
  ).toHaveLength(2);
});

test("keeps focus on the shared retry during a background request that fails", async () => {
  const store = await showPage({ intraday: new Error("offline") });
  const retry = screen.getByRole("button", { name: "重試" });
  retry.focus();
  let rejectRequest: (error: Error) => void = () => {};
  sendRequest.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectRequest = reject;
      }),
  );
  let request: Promise<unknown> = Promise.resolve();
  await act(async () => {
    request = store.dispatch(fetchRealtimeMarketIndex());
  });
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute("aria-disabled", "true");
  await act(async () => {
    rejectRequest(new Error("offline again"));
    await request;
  });
  expect(retry).toHaveFocus();
  expect(retry).toHaveAttribute("aria-disabled", "false");
});

test("[MKT-R14.12] ignores the legacy shared date for both quotes", async () => {
  const legacyQuotes = { ...quotes, dates: undefined };
  await showPage({
    fromDashboard: true,
    intraday: legacyQuotes,
    getHistory: () => ({ data: [{ date: yesterday, price: 100 }] }),
  });
  expect(screen.getAllByText("行情日期不明")).toHaveLength(2);
  expect(screen.getByText("23,100.5")).toBeVisible();
  expect(screen.getByText("252.5")).toBeVisible();
  await openDetailsFromCard(screen.getByRole("link", { name: /大盤指數/ }));
  await selectOneMonth();
  await screen.findByLabelText("櫃買指數歷史走勢（點）");
  expect(screen.getAllByText("行情日期不明")).toHaveLength(2);
  expect(screen.getByText("23,100.5")).toBeVisible();
  expect(screen.getByText("252.5")).toBeVisible();
  expect(getHistoryPoints("加權指數")).toEqual([[yesterday, 100]]);
  expect(getHistoryPoints("櫃買指數")).toEqual([[yesterday, 100]]);
});

test("[MKT-R15.1] applies each range to both charts and replaces a same-date close", async () => {
  const rows = Array.from({ length: 49 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 10, 23 - index)).toISOString().slice(0, 10),
    price: 200 - index,
  }));
  const weekdayRows = Array.from(
    { length: 35 },
    (_, index) => new Date(Date.UTC(2026, 9, 20 + index)),
  )
    .filter((day) => day.getUTCDay() !== 0 && day.getUTCDay() !== 6)
    .map((day) => ({ date: day.toISOString().slice(0, 10), price: 23000 }));
  const firstDate = "2025-10-20";
  await showPage({
    getHistory: (market) => ({
      data:
        market === "tse"
          ? [{ date: firstDate, price: 15000 }, ...weekdayRows]
          : [{ date: today, price: 250 }, ...rows],
    }),
  });
  await selectOneMonth();
  await screen.findByLabelText("櫃買指數歷史走勢（點）");
  expect(screen.getByRole("tab", { name: /^1M/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(getHistoryPoints("加權指數")[0][0]).toBe("2026-10-26");
  expect(getHistoryPoints("加權指數").at(-1)).toEqual([today, 23100.5]);
  expect(getHistoryPoints("櫃買指數")[0][0]).toBe("2026-10-26");
  expect(getHistoryPoints("櫃買指數").at(-1)).toEqual([today, 252.5]);
  await user.click(screen.getByRole("tab", { name: /^ALL/ }));
  expect(getHistoryPoints("加權指數")).toHaveLength(weekdayRows.length + 2);
  expect(getHistoryPoints("加權指數")[0]).toEqual([firstDate, 15000]);
  expect(getHistoryPoints("櫃買指數")).toHaveLength(50);
  expect(sendRequest).toHaveBeenCalledTimes(3);
  expect(writeHistoryCache).toHaveBeenCalledWith(
    "tse",
    expect.objectContaining({
      data: expect.not.arrayContaining([expect.objectContaining({ date: today })]),
    }),
  );
});

test("[MKT-R15.6] plots a past close that the backend corrected later", async () => {
  readHistoryCache.mockImplementation(async (market) => ({
    prices: market === "tse" ? { [yesterday]: 39006.05 } : {},
    lastRevision: 5,
  }));
  await showPage({
    getHistory: (market) => ({
      data: market === "tse" ? [{ date: yesterday, price: 38880.12 }] : [],
      last_revision: 6,
    }),
  });
  await selectOneMonth();
  await screen.findByLabelText("加權指數歷史走勢（點）");

  expect(getHistoryPoints("加權指數")).toContainEqual([yesterday, 38880.12]);
  expect(sendRequest).toHaveBeenCalledWith(
    "market/market-index-historical-prices?market=tse&since_revision=5",
    "get",
    undefined,
    expect.anything(),
  );
  expect(writeHistoryCache).toHaveBeenCalledWith(
    "tse",
    expect.objectContaining({ last_revision: 6 }),
  );
});

test("[MKT-R15.6] plots a corrected close that another tab synced", async () => {
  readHistoryCache.mockImplementation(async (market) => ({
    prices: market === "tse" ? { [yesterday]: 39006.05 } : {},
    lastRevision: 5,
  }));
  const store = await showPage({ getHistory: () => ({ data: [], last_revision: 5 }) });
  await selectOneMonth();
  await screen.findByLabelText("加權指數歷史走勢（點）");
  expect(getHistoryPoints("加權指數")).toContainEqual([yesterday, 39006.05]);

  readHistoryCache.mockImplementation(async (market) => ({
    prices: market === "tse" ? { [yesterday]: 38880.12 } : {},
    lastRevision: 6,
  }));
  sendRequest.mockResolvedValueOnce({ data: [], last_revision: 6 });
  await act(async () => {
    await store.dispatch(fetchMarketIndexHistoricalPrices({ market: "tse" }));
  });

  expect(getHistoryPoints("加權指數")).toContainEqual([yesterday, 38880.12]);
});

test("[MKT-R15.2] plots a lone dated intraday point after history loads", async () => {
  await showPage();
  await selectOneMonth();
  await screen.findByLabelText("加權指數歷史走勢（點）");
  expect(getHistoryPoints("加權指數")).toEqual([[today, 23100.5]]);
});

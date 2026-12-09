import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, type Mock, test, vi } from "vitest";

import { fetchAllCashDividendRecords } from "../../../redux/slices/CashDividendRecordSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { endRipples } from "../../../testing/animation";
import { switchToTimeZoneWestOfUtc } from "../../../testing/timeZone";
import { DESKTOP, mockViewport } from "../../../testing/viewport";
import { stubWorker } from "../../../testing/worker";
import type { CashDividendRecord, TradeRecord } from "../../../types";
import Api from "../../../utils/api";
import { getSidGains } from "../../../utils/capitalGain";
import {
  acceptCurrentSession,
  ACCOUNT_DATA_CLEARED,
  SESSION_VERSION_KEY,
} from "../../../utils/session";
import Dashboard from "../Dashboard/Dashboard";
import Details from "../Details/Details";
import EarningAnalysis from "./EarningAnalysis";

vi.mock("../../../utils/api", () => ({
  ApiError: class extends Error {},
  default: { sendRequest: vi.fn() },
}));
vi.mock("../../../storage/localDatabase");
vi.mock("../../../components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../components")>()),
  MarketIndexSummary: () => null,
  MarketValuePieChart: () => null,
  SimpleCashInvestedLineChart: () => null,
}));
vi.mock(
  "../../../components/HistoricalPriceLineChart/HistoricalPriceLineChart",
  () => ({ default: () => null }),
);
vi.mock("../../../components/StockIntradayLineChart/StockIntradayLineChart", () => ({
  default: () => null,
}));
vi.mock("../../../components/InventoryHistogram/InventoryHistogram", () => ({
  default: () => null,
}));

const NAMES: { [sid: string]: string } = {
  "2330": "台積電",
  "2317": "鴻海",
  "2603": "長榮",
  "0050": "元大台灣50",
};

const sendRequest = Api.sendRequest as Mock;
const user = userEvent.setup();
let canFetchNames = true;
let nextId = 1;

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });
  stubWorker(() => []);
});

beforeEach(() => {
  // PERF-R18 and PERF-R19 scenarios take place in 2026.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-08-03T04:00:00Z"));
  mockViewport(DESKTOP);
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  // Each test is a new document: its view history starts empty.
  localStorage.setItem(SESSION_VERSION_KEY, `test-${nextId}`);
  acceptCurrentSession();
  window.history.replaceState(null, "", "/");
  canFetchNames = true;
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/company-names")) {
      if (!canFetchNames) throw new TypeError("Failed to fetch");
      const sids = new URLSearchParams(endpoint.split("?")[1]).get("sids") ?? "";
      return Object.fromEntries(
        sids.split(",").map((sid) => [sid, NAMES[sid] ?? null]),
      );
    }
    if (endpoint.startsWith("market/current-stock-info")) return {};
    if (endpoint.startsWith("market/intraday-prices")) return { date: null };
    if (endpoint.startsWith("market/historical-prices")) return { data: [] };
    if (endpoint.startsWith("memo")) return { data: [] };
    return {};
  });
});

afterEach(() => {
  vi.useRealTimers();
  localStorage.removeItem(SESSION_VERSION_KEY);
  acceptCurrentSession();
});

function trade(
  sid: string,
  date: string,
  quantity: number,
  price: number,
): TradeRecord {
  return {
    id: nextId++,
    deal_time: date,
    sid,
    company_name: NAMES[sid] ?? "",
    deal_price: price,
    deal_quantity: quantity,
    handling_fee: 0,
  };
}

function dividend(sid: string, date: string, amount: number): CashDividendRecord {
  return {
    id: nextId++,
    deal_time: date,
    sid,
    company_name: NAMES[sid] ?? "",
    cash_dividend: amount,
  };
}

/** Puts the records in the store as the trade record worker computes them. */
function loadRecords(
  trades: TradeRecord[],
  dividends: CashDividendRecord[] = [],
): void {
  const sorted = [...trades].sort((a, b) => a.deal_time.localeCompare(b.deal_time));
  const sidTradeRecordsMap: { [sid: string]: TradeRecord[] } = {};
  for (const record of sorted) (sidTradeRecordsMap[record.sid] ??= []).push(record);
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("trades", "1"));
    store.dispatch(
      fetchAllTradeRecords.fulfilled(
        {
          tradeRecords: [...sorted].reverse(),
          sidTradeRecordsMap,
          sidHandlingFeeMap: {},
          ...getSidGains(sidTradeRecordsMap),
          sidCashInvestedMap: {},
          stockWarehouse: {},
          totalCashInvested: 0,
          grossHandlingFee: 0,
          cashInvestedChartData: [],
          tradeVolumeChartData: [],
          averageCashInvested: 0,
        },
        "trades",
        "1",
      ),
    );
    store.dispatch(fetchAllCashDividendRecords.pending("dividends"));
    store.dispatch(fetchAllCashDividendRecords.fulfilled(dividends, "dividends"));
  });
}

// PERF-R11.1: three 2330 trades, a gain of 25,000.
const PERF_R11_1 = (): TradeRecord[] => [
  trade("2330", "2026-07-30", 1000, 100),
  trade("2330", "2026-07-31", 1000, 110),
  trade("2330", "2026-08-02", -1500, 120),
];

// PERF-R13.1: PERF-R11.1, a 2317 loss of 10,000, and a 0050 dividend of 3,000.
const PERF_R13_1 = (): { trades: TradeRecord[]; dividends: CashDividendRecord[] } => ({
  trades: [
    ...PERF_R11_1(),
    trade("2317", "2026-07-31", 1000, 100),
    trade("2317", "2026-08-02", -1000, 90),
  ],
  dividends: [dividend("0050", "2026-08-02", 3000)],
});

// PERF-R18.1: one stock sold over two years, with a dividend in each.
const PERF_R18_1 = (): { trades: TradeRecord[]; dividends: CashDividendRecord[] } => ({
  trades: [
    trade("2330", "2024-03-01", 1000, 100),
    trade("2330", "2025-06-02", -400, 120),
    trade("2330", "2026-02-02", -600, 90),
  ],
  dividends: [
    dividend("2330", "2025-07-10", 1000),
    dividend("2330", "2026-01-01", 500),
  ],
});

function renderApp(path: string): ReturnType<typeof createBrowserRouter> {
  window.history.replaceState(null, "", path);
  const router = createBrowserRouter([
    { path: "/", element: <Dashboard /> },
    { path: "/earning-analysis", element: <EarningAnalysis /> },
    { path: "/market/:sid", element: <Details /> },
  ]);
  render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>,
  );
  return router;
}

/** Opens the page from the dashboard, so the page has an entry to go back to. */
async function openFromDashboard(): Promise<ReturnType<typeof createBrowserRouter>> {
  const router = renderApp("/");
  await clickDashboardCard();
  return router;
}

/** Clicks the dashboard's 實現損益 card, which opens the page once its ripple ends. */
async function clickDashboardCard(): Promise<void> {
  await user.click(await screen.findByRole("link", { name: /^實現損益/ }));
  endRipples();
}

const kindTab = (name: string): HTMLElement => screen.getByRole("tab", { name });

async function pickKind(name: string): Promise<void> {
  await user.click(kindTab(name));
}

const yearColumns = (): HTMLElement[] =>
  screen.queryAllByRole("button", { name: /^\d{4} 年/ });

const yearColumn = (year: string): HTMLElement =>
  screen.getByRole("button", { name: new RegExp(`^${year} 年`) });

const pressedYears = (): string[] =>
  yearColumns()
    .filter((column) => column.getAttribute("aria-pressed") === "true")
    .map((column) => column.dataset.year ?? "");

/** The summary's label, total, capital gain and dividends, as one string. */
const summaryText = (): string =>
  screen.getByText(/實現損益$/, { selector: "p" }).parentElement?.textContent ?? "";

/** The waterfall's rows from top to bottom, the total row last. */
function waterfallRows(): string[] {
  const list = screen.queryByRole("list");
  if (!list) return [];
  return within(list)
    .getAllByRole("listitem")
    .map((item) => item.textContent ?? "");
}

test("[PERF-R14.1] the card opens the page on 合計 with every year", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  const router = await openFromDashboard();

  expect(router.state.location.pathname).toBe("/earning-analysis");
  expect(kindTab("合計")).toHaveAttribute("aria-selected", "true");
  expect(pressedYears()).toEqual([]);

  await pickKind("現金股利");
  await user.click(yearColumn("2025"));
  expect(kindTab("現金股利")).toHaveAttribute("aria-selected", "true");
  expect(pressedYears()).toEqual(["2025"]);

  await user.click(screen.getByRole("button", { name: "回儀表板" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  await clickDashboardCard();

  expect(router.state.location.pathname).toBe("/earning-analysis");
  expect(await screen.findByRole("tab", { name: "合計" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(pressedYears()).toEqual([]);
});

test("[PERF-R14.2] the stock page's back button keeps the kind and the year", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  const router = await openFromDashboard();

  await pickKind("資本利得");
  await user.click(yearColumn("2025"));
  await user.click(screen.getByRole("link", { name: /^台積電/ }));
  // The row shows its ripple before it opens the stock.
  act(() => endRipples());
  expect(router.state.location.pathname).toBe("/market/2330");
  await user.click(await screen.findByRole("button", { name: "返回" }));

  await waitFor(() => expect(router.state.location.pathname).toBe("/earning-analysis"));
  expect(await screen.findByRole("tab", { name: "資本利得" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(pressedYears()).toEqual(["2025"]);
});

test("[PERF-R14.3] a reload on the stock page drops the kept kind and year", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  const router = await openFromDashboard();

  await pickKind("資本利得");
  await user.click(yearColumn("2025"));
  await user.click(screen.getByRole("link", { name: /^台積電/ }));
  // The row shows its ripple before it opens the stock.
  act(() => endRipples());
  expect(router.state.location.pathname).toBe("/market/2330");
  // A reload starts a document whose view history is empty, as a new account session
  // empties it; the browser's history entries stay.
  localStorage.setItem(SESSION_VERSION_KEY, "reloaded");
  acceptCurrentSession();
  await user.click(await screen.findByRole("button", { name: "返回" }));

  await waitFor(() => expect(router.state.location.pathname).toBe("/earning-analysis"));
  expect(await screen.findByRole("tab", { name: "合計" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(pressedYears()).toEqual([]);
});

test("[PERF-R15.1] lists each stock's capital gain, gains first", async () => {
  const { trades, dividends } = PERF_R13_1();
  loadRecords(
    [
      ...trades,
      trade("0050", "2026-08-02", 1000, 50),
      trade("2603", "2026-07-31", 1000, 50),
      trade("2603", "2026-08-02", -1000, 49),
    ],
    dividends,
  );
  renderApp("/earning-analysis");
  await pickKind("資本利得");

  await waitFor(() =>
    expect(waterfallRows()).toEqual([
      "台積電2330+$25,000",
      "鴻海2317-$10,000",
      "長榮2603-$1,000",
      "資本利得+$14,000",
    ]),
  );
});

test("[PERF-R15.2] lists each stock's dividends, without a stock at $0", async () => {
  loadRecords(
    [],
    [
      dividend("2330", "2026-07-01", 1000),
      dividend("2330", "2026-07-02", 2000),
      dividend("0050", "2026-07-03", 1500),
      dividend("2317", "2026-07-04", 0),
    ],
  );
  renderApp("/earning-analysis");
  await pickKind("現金股利");

  await waitFor(() =>
    expect(waterfallRows()).toEqual([
      "台積電2330+$3,000",
      "元大台灣500050+$1,500",
      "現金股利+$4,500",
    ]),
  );
});

test("[PERF-R15.3] 合計 adds each stock's capital gain and dividends", async () => {
  const { trades, dividends } = PERF_R13_1();
  loadRecords(trades, [...dividends, dividend("2317", "2026-08-02", 4000)]);
  renderApp("/earning-analysis");

  await waitFor(() =>
    expect(waterfallRows()).toEqual([
      "台積電2330+$25,000",
      "元大台灣500050+$3,000",
      "鴻海2317-$6,000",
      "實現損益+$22,000",
    ]),
  );
});

test("[PERF-R15.4] a row opens its stock page", async () => {
  const { trades, dividends } = PERF_R13_1();
  loadRecords(trades, dividends);
  const router = renderApp("/earning-analysis");

  await user.click(await screen.findByRole("link", { name: /^鴻海/ }));
  expect(router.state.location.pathname).toBe("/earning-analysis");

  act(() => endRipples());
  expect(router.state.location.pathname).toBe("/market/2317");
});

test("[PERF-R15.5] a stock that rounds to $0 still counts in the total", async () => {
  loadRecords([
    trade("2330", "2026-08-01", 1000, 100),
    trade("2330", "2026-08-02", -1000, 101.0004),
    trade("2317", "2026-08-01", 4, 100),
    trade("2317", "2026-08-02", -4, 100.1),
    trade("2603", "2026-08-01", 4, 50),
    trade("2603", "2026-08-02", -4, 50.1),
  ]);
  renderApp("/earning-analysis");
  await pickKind("資本利得");

  await waitFor(() =>
    expect(waterfallRows()).toEqual(["台積電2330+$1,000", "資本利得+$1,001"]),
  );
});

test("the total bar stays inside its track when it passes the last row", async () => {
  // PERF-R15.5's records: the total, +$1,001, ends past the last row's +$1,000.
  loadRecords([
    trade("2330", "2026-08-01", 1000, 100),
    trade("2330", "2026-08-02", -1000, 101.0004),
    trade("2317", "2026-08-01", 4, 100),
    trade("2317", "2026-08-02", -4, 100.1),
    trade("2603", "2026-08-01", 4, 50),
    trade("2603", "2026-08-02", -4, 50.1),
  ]);
  renderApp("/earning-analysis");
  await pickKind("資本利得");
  await waitFor(() => expect(waterfallRows()).toHaveLength(2));

  const totalRow = within(screen.getByRole("list")).getAllByRole("listitem")[1];
  const bar = [...totalRow.querySelectorAll<HTMLElement>("span")].find(
    (span) => span.style.width !== "",
  );
  if (!bar) throw new Error("The total row has no bar");
  const end = parseFloat(bar.style.left) + parseFloat(bar.style.width);
  expect(end).toBeLessThanOrEqual(100);
});

test("[PERF-R16.1] a row shows the sid without the company name", async () => {
  canFetchNames = false;
  loadRecords(PERF_R11_1());
  renderApp("/earning-analysis");

  expect(
    await screen.findByText("暫時取不到公司名稱，先以股票代號顯示。"),
  ).toBeVisible();
  expect(waterfallRows()).toEqual(["2330+$25,000", "實現損益+$25,000"]);
});

test("[PERF-R16.2] names a stock that is $0 across every year", async () => {
  loadRecords([
    trade("2603", "2024-03-01", 1000, 50),
    trade("2603", "2024-09-02", -500, 52),
    trade("2603", "2025-04-01", -500, 48),
  ]);
  renderApp("/earning-analysis");
  expect(waterfallRows()).toEqual([]);

  await user.click(yearColumn("2024"));

  await waitFor(() =>
    expect(waterfallRows()).toEqual(["長榮2603+$1,000", "實現損益+$1,000"]),
  );
});

test("[PERF-R17.1] without a sell or a dividend, the page offers to add one", async () => {
  loadRecords([trade("2330", "2026-08-02", 1000, 100)]);
  renderApp("/earning-analysis");

  expect(screen.queryByText(/實現損益$/, { selector: "p" })).not.toBeInTheDocument();
  expect(yearColumns()).toEqual([]);
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增交易紀錄" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "新增現金股利" }));

  expect(await screen.findByRole("dialog", { name: "新增現金股利" })).toBeVisible();
});

test("[PERF-R17.2] a kind without amounts shows a note in the waterfall's place", async () => {
  loadRecords(PERF_R11_1());
  renderApp("/earning-analysis");
  await pickKind("現金股利");

  expect(summaryText()).toContain("+$25,000");
  expect(screen.queryByRole("list")).not.toBeInTheDocument();
  expect(
    screen.getByText("還沒有現金股利紀錄。新增後，每檔股票的現金股利會列在這裡。"),
  ).toBeVisible();
});

test("[PERF-R18.1] counts each sell and dividend in its own year", async () => {
  switchToTimeZoneWestOfUtc();
  expect(new Date("2026-01-01").getFullYear()).toBe(2025);
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  renderApp("/earning-analysis");

  await user.click(yearColumn("2025"));
  expect(summaryText()).toBe("2025 年實現損益+$9,000資本利得+$8,000現金股利+$1,000");

  await user.click(yearColumn("2026"));
  expect(summaryText()).toBe("2026 年實現損益-$5,500資本利得-$6,000現金股利+$500");
});

test("[PERF-R19.1] a year without earnings still has a column", () => {
  loadRecords(
    [trade("2330", "2024-03-01", 1000, 100), trade("2330", "2025-06-02", -400, 120)],
    [dividend("0050", "2023-07-17", 1000)],
  );
  renderApp("/earning-analysis");

  expect(yearColumns().map((column) => column.textContent)).toEqual([
    "2023+$1,000",
    "2024$0",
    "2025+$8,000",
    "2026$0",
  ]);
});

test("[PERF-R19.2] the columns follow the kind", async () => {
  loadRecords(
    [trade("2330", "2024-03-01", 1000, 100), trade("2330", "2025-06-02", -400, 120)],
    [dividend("0050", "2023-07-17", 1000)],
  );
  renderApp("/earning-analysis");
  await pickKind("資本利得");

  expect(yearColumns().map((column) => column.textContent)).toEqual([
    "2023$0",
    "2024$0",
    "2025+$8,000",
    "2026$0",
  ]);
});

test("[PERF-R19.3] records only in this year draw no yearly chart", async () => {
  loadRecords([], [dividend("2330", "2026-07-09", 2000)]);
  renderApp("/earning-analysis");

  expect(screen.queryByText("各年度")).not.toBeInTheDocument();
  expect(yearColumns()).toEqual([]);
  await waitFor(() =>
    expect(waterfallRows()).toEqual(["台積電2330+$2,000", "實現損益+$2,000"]),
  );
});

test("[PERF-R20.1] a second click on the year shows every year again", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  renderApp("/earning-analysis");

  await user.click(yearColumn("2025"));
  expect(pressedYears()).toEqual(["2025"]);
  expect(yearColumns().map((column) => column.dataset.year)).toEqual(["2025", "2026"]);

  await user.click(yearColumn("2025"));
  expect(pressedYears()).toEqual([]);
  expect(summaryText()).toBe("實現損益+$3,500資本利得+$2,000現金股利+$1,500");
});

test("[PERF-R20.1] 看全部年度 also clears the year", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  renderApp("/earning-analysis");

  await user.click(yearColumn("2025"));
  await user.click(screen.getByRole("button", { name: "看全部年度" }));

  expect(pressedYears()).toEqual([]);
  expect(screen.queryByRole("button", { name: "看全部年度" })).not.toBeInTheDocument();
});

test("[PERF-R20.2] switching the kind keeps the year", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  renderApp("/earning-analysis");

  await user.click(yearColumn("2026"));
  await pickKind("資本利得");

  expect(pressedYears()).toEqual(["2026"]);
  await waitFor(() =>
    expect(waterfallRows()).toEqual(["台積電2330-$6,000", "資本利得-$6,000"]),
  );
});

test("[PERF-R21.1] the total does not follow the kind", async () => {
  const { trades, dividends } = PERF_R18_1();
  loadRecords(trades, dividends);
  renderApp("/earning-analysis");
  expect(summaryText()).toBe("實現損益+$3,500資本利得+$2,000現金股利+$1,500");

  await pickKind("資本利得");

  expect(summaryText()).toBe("實現損益+$3,500資本利得+$2,000現金股利+$1,500");
});

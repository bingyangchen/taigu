import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import {
  MemoryRouter,
  type NavigateFunction,
  Route,
  Routes,
  useNavigate,
} from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, type Mock, test, vi } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import OfflineNotice from "../../../components/OfflineNotice/OfflineNotice";
import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import {
  changeStockDetailChartMode,
  type StockDetailChartMode,
} from "../../../redux/slices/MainPageSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { mockNetworkStatus } from "../../../testing/network";
import { DESKTOP, mockViewport } from "../../../testing/viewport";
import { computeTradeRecordState, stubWorker } from "../../../testing/worker";
import type { ComputedTradeRecordState } from "../../../types";
import Api from "../../../utils/api";
import { ACCOUNT_DATA_CLEARED } from "../../../utils/session";
import Details from "./Details";

vi.mock("../../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
vi.mock("../../../storage/localDatabase");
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

const sendRequest = Api.sendRequest as Mock;
let price = 23.45;
let canFetchClosePrices = true;
let network: ReturnType<typeof mockNetworkStatus>;

async function advance(milliseconds: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });

  // jsdom has no Worker; the inventory histogram does not matter here.
  stubWorker(() => []);
});

beforeEach(() => {
  vi.useFakeTimers();
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  price = 23.45;
  canFetchClosePrices = true;
  network = mockNetworkStatus();
  network.setOnline(true);
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/current-stock-info")) {
      if (!network.isOnline()) throw new TypeError("Failed to fetch");
      const sid = new URLSearchParams(endpoint.split("?")[1]).get("sids") ?? "";
      return { [sid]: { sid, name: sid, close: price, fluct_price: 0 } };
    }
    if (endpoint.startsWith("market/intraday-prices")) return { date: null };
    if (endpoint.startsWith("market/historical-prices")) {
      if (!canFetchClosePrices) throw new TypeError("Failed to fetch");
      return { data: [] };
    }
    if (endpoint === "account/me") {
      return {
        id: "1",
        email: "demo@example.com",
        username: "示範帳號",
        avatar_url: "",
        is_superuser: false,
        subscription: { plan: "standard", market_refresh_interval_seconds: 30 },
      };
    }
    return {};
  });
});

afterEach(() => {
  vi.useRealTimers();
});

test("[ACCT-R18.16] shows the new price 2 seconds after the network is back", async () => {
  mockViewport(DESKTOP);
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/market/2330"]}>
        <Routes>
          <Route
            path="/market/:sid"
            element={
              <>
                <Details />
                <OfflineNotice narrowPlacement="aboveNavigationBar" />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
  await advance(0);
  expect(screen.getByText("23.45")).toBeInTheDocument();

  network.setOnline(false);
  price = 23.55;
  await advance(60_000);
  expect(screen.getByRole("status")).toHaveTextContent("沒有網路連線");
  network.setOnline(true);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await advance(1999);
  expect(screen.getByText("23.45")).toBeInTheDocument();
  await advance(1);
  expect(screen.getByText("23.55")).toBeInTheDocument();
});

let navigateInTest: NavigateFunction;

function CaptureNavigate() {
  navigateInTest = useNavigate();
  return null;
}

async function showStandardDetails(
  path: string,
  chartMode: StockDetailChartMode,
): Promise<void> {
  mockViewport(DESKTOP);
  await store.dispatch(fetchAccountInfo());
  store.dispatch(changeStockDetailChartMode(chartMode));
  sendRequest.mockClear();
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <CaptureNavigate />
        <Routes>
          <Route path="/market/:sid" element={<Details />} />
          <Route path="/market/holding/:sid" element={<Details />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  );
  await advance(0);
}

function countRequests(endpoint: string): number {
  return sendRequest.mock.calls.filter(([calledEndpoint]) =>
    String(calledEndpoint).startsWith(endpoint),
  ).length;
}

function countStockRequests(sid: string) {
  return {
    price: countRequests(`market/current-stock-info?sids=${sid}`),
    intraday: countRequests(`market/intraday-prices?sid=${sid}`),
    closes: countRequests(`market/historical-prices?sid=${sid}&`),
  };
}

async function switchToStock(sid: string): Promise<void> {
  act(() => {
    void navigateInTest(`/market/holding/${sid}`, { replace: true });
  });
  await advance(0);
}

async function selectChartRange(name: string): Promise<void> {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("tab", { name }));
  await advance(0);
}

test("[MKT-R12.2] refreshes the price and intraday prices without fetching closes", async () => {
  await showStandardDetails("/market/2330", "intraday");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 1, closes: 0 });

  await advance(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 2, intraday: 2, closes: 0 });
  await advance(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 3, closes: 0 });
});

test("[MKT-R12.3] fetches closes once and refreshes only the price", async () => {
  await showStandardDetails("/market/2330", "1M");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 0, closes: 1 });

  await advance(60_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 1 });
  await selectChartRange("1Y，最近 365 天");
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 1 });
});

test("[MKT-R12.4] fetches what each selected range draws", async () => {
  await showStandardDetails("/market/2330", "intraday");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 1, closes: 0 });

  await selectChartRange("1M，最近 30 天");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 1, closes: 1 });
  await selectChartRange("今日");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 2, closes: 1 });
});

test("[MKT-R12.5] fetches closes again with the next price refresh after a failure", async () => {
  canFetchClosePrices = false;
  await showStandardDetails("/market/2330", "1M");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 0, closes: 1 });

  canFetchClosePrices = true;
  await advance(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 2, intraday: 0, closes: 2 });
  await advance(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 2 });
});

test("[MKT-R12.6] fetches closes again after switching away and back", async () => {
  await showStandardDetails("/market/holding/2330", "1M");
  expect(countStockRequests("2330").closes).toBe(1);

  await switchToStock("2454");
  expect(countStockRequests("2454").closes).toBe(1);
  await switchToStock("2330");
  expect(countStockRequests("2330").closes).toBe(2);
  expect(countStockRequests("2454").closes).toBe(1);
});

interface TradeRecordResults {
  sidCashInvestedMap?: Record<string, number>;
  stockWarehouse?: Record<string, number[]>;
  sidGainMap?: Record<string, number>;
}

// Stands in for the results the trade records worker computes.
function putTradeRecordResults({
  sidCashInvestedMap = {},
  stockWarehouse = {},
  sidGainMap = {},
}: TradeRecordResults): void {
  putTradeRecordState({
    tradeRecords: [],
    sidTradeRecordsMap: {},
    sidHandlingFeeMap: {},
    sidGainMap,
    sidYearlyGainMap: {},
    sidCashInvestedMap,
    stockWarehouse,
    totalCashInvested: Object.values(sidCashInvestedMap).reduce(
      (sum, amount) => sum + amount,
      0,
    ),
    grossHandlingFee: 0,
    cashInvestedChartData: [],
    tradeVolumeChartData: [],
    averageCashInvested: 0,
  });
}

// The store drops a result whose request it never saw start, so the request starts first.
function putTradeRecordState(state: ComputedTradeRecordState): void {
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("request", "1"));
    store.dispatch(fetchAllTradeRecords.fulfilled(state, "request", "1"));
  });
}

// Puts 2330's trade records, given in the order the user added them, through the trade
// records worker's own code.
async function putTradeRecordsOf2330(
  records: { dealTime: string; price: number; shares: number; fee?: number }[],
): Promise<void> {
  const state = await computeTradeRecordState(
    records.map(({ dealTime, price, shares, fee = 0 }, index) => ({
      id: index + 1,
      deal_time: dealTime,
      sid: "2330",
      company_name: "台積電",
      deal_price: price,
      deal_quantity: shares,
      handling_fee: fee,
    })),
  );
  putTradeRecordState(state);
}

function summaryValue(label: string): Element | null {
  return screen.getByText(label).nextElementSibling;
}

// DollarSign draws its 「$」 in CSS, which tests do not load, so the 「$」 is checked
// as the DollarSign element right before the number.
function expectDollars(label: string, amount: string): void {
  const value = summaryValue(label);
  expect(value?.firstElementChild).toHaveClass(dollarSignStyles.main);
  expect(value?.firstElementChild?.nextSibling?.textContent).toBe(amount);
  expect(value?.textContent).toBe(amount);
}

test("[STOCK-R2.3] writes a flat change without an arrow", async () => {
  await showStandardDetails("/market/2330", "intraday");
  const change = screen.getByText("0.00 (0.00%)");
  // The price sits right before the line of the change, its $ drawn by DollarSign.
  const price = change.parentElement?.previousElementSibling;
  expect(price?.firstElementChild).toHaveClass(dollarSignStyles.main);
  expect(price?.textContent).toBe("23.45");
});

test("[STOCK-R2.4] writes no change percent without a previous close", async () => {
  price = 0;
  await showStandardDetails("/market/1101", "intraday");
  expect(screen.getByText("0.00 (--)")).toBeInTheDocument();
});

test("[STOCK-R6.1] summarizes a holding", async () => {
  price = 600;
  await showStandardDetails("/market/2330", "intraday");
  // HOLD-R2 and HOLD-R3 compute these from the scenario's one buy of 1,000 shares at 500.
  putTradeRecordResults({
    sidCashInvestedMap: { "2330": 500_000 },
    stockWarehouse: { "2330": Array<number>(1000).fill(500) },
  });
  expectDollars("現金投入", "500,000");
  expectDollars("市值", "600,000");
  // The unit is a separate element with no space before it.
  expect(summaryValue("庫存")).toHaveTextContent(/^1張$/);
  expectDollars("平均成本", "500");
  expect(summaryValue("實現損益")).toHaveTextContent(/^\$0$/);
});

test("[HOLD-R2.1] takes a sale out of the earliest buys first", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  await putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-02-01", price: 120, shares: 1000 },
    { dealTime: "2024-03-01", price: 130, shares: -1500 },
  ]);
  expect(summaryValue("庫存")).toHaveTextContent(/^500股$/);
  expectDollars("現金投入", "60,000");
  expectDollars("平均成本", "120");
});

test("[HOLD-R2.2] orders trades by their dates, not by when they were added", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  await putTradeRecordsOf2330([
    { dealTime: "2024-02-01", price: 120, shares: 1000 },
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-03-01", price: 130, shares: -1000 },
  ]);
  expectDollars("平均成本", "120");
});

test("[HOLD-R2.3] orders the buys of one day by when they were added", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  await putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-01-02", price: 110, shares: 1000 },
    { dealTime: "2024-01-03", price: 120, shares: -1000 },
  ]);
  expectDollars("平均成本", "110");
});

test("[HOLD-R3.1] leaves the handling fee out of the cash invested", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  await putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000, fee: 142 },
  ]);
  expectDollars("現金投入", "100,000");
  expectDollars("平均成本", "100");
});

test("[STOCK-R6.2] summarizes a stock the user does not hold", async () => {
  await showStandardDetails("/market/2454", "intraday");
  putTradeRecordResults({});
  expectDollars("現金投入", "0");
  expectDollars("市值", "0");
  expect(summaryValue("實現損益")).toHaveTextContent(/^\$0$/);
  // The unit is a separate element with no space before it.
  expect(summaryValue("庫存")).toHaveTextContent(/^0股$/);
  expect(summaryValue("平均成本")).toHaveTextContent(/^--$/);
});

test("[STOCK-R6.4] rounds an average cost to two decimals", async () => {
  await showStandardDetails("/market/2330", "intraday");
  // HOLD-R3 computes these from the scenario's buys: 1,000 shares at 500 and 2,000 at 505.5.
  putTradeRecordResults({
    sidCashInvestedMap: { "2330": 1_511_000 },
    stockWarehouse: {
      "2330": [...Array<number>(1000).fill(500), ...Array<number>(2000).fill(505.5)],
    },
  });
  expectDollars("平均成本", "503.67");
});

test("[STOCK-R6.3] puts the sign of a realized gain or loss before the dollar sign", async () => {
  await showStandardDetails("/market/2330", "intraday");
  // PERF-R11 computes these gains from the scenario's trades: (503 - 500) × 1,000 and
  // (99 - 100) × 1,000.
  putTradeRecordResults({ sidGainMap: { "2330": 3000, "2317": -1000 } });
  expect(screen.getByText("實現損益").nextElementSibling).toHaveTextContent("+$3,000");

  await switchToStock("2317");
  expect(screen.getByText("實現損益").nextElementSibling).toHaveTextContent("-$1,000");
});

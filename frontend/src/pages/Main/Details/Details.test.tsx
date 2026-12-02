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
  vi.stubGlobal(
    "Worker",
    class {
      public onmessage: ((event: { data: number[] }) => void) | null = null;
      public postMessage(): void {
        queueMicrotask(() => this.onmessage?.({ data: [] }));
      }
      public terminate(): void {}
    },
  );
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
      return { [sid]: { sid, name: sid, close: price } };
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

/** The text before and after the dollar sign, which CSS draws, in a summary value. */
function getTextAroundDollarSign(label: string): [string, string] {
  const value = screen.getByText(label).nextElementSibling;
  const dollarSign = value?.querySelector("span");
  if (!dollarSign) throw new Error(`No dollar sign next to ${label}`);
  const textBefore = [...value!.childNodes]
    .slice(0, [...value!.childNodes].indexOf(dollarSign))
    .map((node) => node.textContent)
    .join("");
  const textAfter = [...value!.childNodes]
    .slice([...value!.childNodes].indexOf(dollarSign) + 1)
    .map((node) => node.textContent)
    .join("");
  return [textBefore, textAfter];
}

test("[STOCK-R6.3] puts the sign of a realized gain or loss before the dollar sign", async () => {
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

/** The text before and after the dollar sign, which CSS draws, in a summary value. */
function getTextAroundDollarSign(label: string): [string, string] {
  const value = screen.getByText(label).nextElementSibling;
  const dollarSign = value?.querySelector("span");
  if (!dollarSign) throw new Error(`No dollar sign next to ${label}`);
  const textBefore = [...value!.childNodes]
    .slice(0, [...value!.childNodes].indexOf(dollarSign))
    .map((node) => node.textContent)
    .join("");
  const textAfter = [...value!.childNodes]
    .slice([...value!.childNodes].indexOf(dollarSign) + 1)
    .map((node) => node.textContent)
    .join("");
  return [textBefore, textAfter];
}

test("[STOCK-R6.3] puts the sign of a realized gain or loss before the dollar sign", async () => {
  // PERF-R11 computes these gains from the scenario's trades: (503 - 500) × 1,000 and
  // (99 - 100) × 1,000.
  store.dispatch(
    fetchAllTradeRecords.fulfilled(
      {
        tradeRecords: [],
        sidTradeRecordsMap: {},
        sidHandlingFeeMap: {},
        sidGainMap: { "2330": 3000, "2317": -1000 },
        sidCashInvestedMap: {},
        stockWarehouse: {},
        totalCashInvested: 0,
        grossHandlingFee: 0,
        cashInvestedChartData: [],
        tradeVolumeChartData: [],
        averageCashInvested: 0,
      },
      "request",
      "1",
    ),
  );
  await showStandardDetails("/market/2330", "intraday");

  expect(getTextAroundDollarSign("實現損益")).toEqual(["+", "3,000"]);

  await switchToStock("2317");
  expect(getTextAroundDollarSign("實現損益")).toEqual(["-", "1,000"]);
});

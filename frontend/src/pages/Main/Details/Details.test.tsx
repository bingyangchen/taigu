import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import {
  matchRoutes,
  type NavigateFunction,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { beforeEach, expect, type Mock, onTestFinished, test, vi } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import OfflineNotice from "../../../components/OfflineNotice/OfflineNotice";
import { fetchAccountInfo } from "../../../redux/slices/AccountSlice";
import { fetchAllCashDividendRecords } from "../../../redux/slices/CashDividendRecordSlice";
import {
  changeMarketPageSubpage,
  changeStockDetailChartMode,
  type StockDetailChartMode,
} from "../../../redux/slices/MainPageSlice";
import { fetchSingleStockInfo } from "../../../redux/slices/StockInfoSlice";
import { fetchAllTradePlans } from "../../../redux/slices/TradePlanSlice";
import {
  fetchAllTradeRecords,
  updateRecord,
} from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import appRoutes from "../../../router";
import { STANDARD_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { getByCombinedText } from "../../../testing/combinedText";
import { advanceFakeTime } from "../../../testing/fakeTime";
import { mockNetworkStatus } from "../../../testing/network";
import { TestRouter } from "../../../testing/router";
import { makeStockInfo } from "../../../testing/stockInfo";
import { switchToTimeZoneWestOfUtc } from "../../../testing/timeZone";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../../testing/viewport";
import type {
  CashDividendRecord,
  CompanyInfo,
  MaterialFact,
  TradePlan,
  TradeRecord,
} from "../../../types";
import Api from "../../../utils/api";
import { ACCOUNT_DATA_CLEARED } from "../../../utils/session";
import Details from "./Details";
import priceStyles from "./PriceSection.module.scss";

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
let quoteDate: string | null;
let priceChange = 0;
let tradedShares = 0;
let delistedSids: string[] = [];
let closes: { date: string; price: number }[] = [];
let canFetchClosePrices = true;
let canReachPrices = true;
let companyInfoOf: (sid: string) => CompanyInfo | Promise<CompanyInfo> | undefined;

const STOCK_NAMES: Record<string, string> = {
  "2330": "台積電",
  "2454": "聯發科",
  "2317": "鴻海",
  "6488": "環球晶",
};
let network: ReturnType<typeof mockNetworkStatus>;

beforeEach(() => {
  vi.useFakeTimers();
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  price = 23.45;
  quoteDate = "2026-10-21";
  priceChange = 0;
  tradedShares = 0;
  delistedSids = [];
  closes = [];
  canFetchClosePrices = true;
  canReachPrices = true;
  companyInfoOf = () => undefined;
  network = mockNetworkStatus();
  network.setOnline(true);
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/current-stock-info")) {
      if (!network.isOnline() || !canReachPrices) {
        throw new TypeError("Failed to fetch");
      }
      const sid = new URLSearchParams(endpoint.split("?")[1]).get("sids") ?? "";
      return {
        [sid]: makeStockInfo({
          sid,
          name: STOCK_NAMES[sid] ?? sid,
          close: price,
          fluct_price: priceChange,
          quantity: tradedShares,
          date: quoteDate,
          is_delisted: delistedSids.includes(sid),
        }),
      };
    }
    if (endpoint.startsWith("market/intraday-prices")) return { date: null };
    if (endpoint.startsWith("market/company-names")) {
      const sids = decodeURIComponent(endpoint.split("sids=")[1] ?? "").split(",");
      return Object.fromEntries(sids.map((sid) => [sid, STOCK_NAMES[sid] ?? sid]));
    }
    if (endpoint.startsWith("market/historical-prices")) {
      if (!canFetchClosePrices) throw new TypeError("Failed to fetch");
      return { data: closes };
    }
    if (endpoint.startsWith("stock-memo/company-info")) {
      const sid = new URLSearchParams(endpoint.split("?")[1]).get("sids") ?? "";
      const companyInfo = await companyInfoOf(sid);
      return companyInfo ? { [sid]: companyInfo } : {};
    }
    if (endpoint === "account/me") return STANDARD_ACCOUNT;
    return {};
  });
});

const STALE_PRICE_NOTICE = "資料暫時無法更新，畫面顯示的是最近一次取得的資訊。";

// 2330's page for a Standard user, whose price refreshes every 30 seconds, with the
// app's offline notice beside it.
async function showRefreshingDetails(): Promise<void> {
  mockViewport(DESKTOP);
  await store.dispatch(fetchAccountInfo());
  store.dispatch(changeStockDetailChartMode("intraday"));
  render(
    <Provider store={store}>
      <TestRouter initialEntries={["/market/2330"]}>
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
      </TestRouter>
    </Provider>,
  );
  await advanceFakeTime(0);
  expect(screen.getByText("23.45")).toBeInTheDocument();
}

// The server stops answering while the device stays online, and the next refresh fails.
async function failNextRefresh(): Promise<void> {
  canReachPrices = false;
  await advanceFakeTime(30_000);
}

async function clickRetryPrice(): Promise<void> {
  const notice = screen.getByText(STALE_PRICE_NOTICE).parentElement as HTMLElement;
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(within(notice).getByRole("button", { name: "重試" }));
  await advanceFakeTime(0);
}

test("[STOCK-R3.1] keeps the last price when a refresh fails", async () => {
  await showRefreshingDetails();
  await failNextRefresh();
  const notice = screen.getByText(STALE_PRICE_NOTICE).parentElement as HTMLElement;
  expect(within(notice).getByRole("button", { name: "重試" })).toBeInTheDocument();
  // The spec's 頁面上方 (top of the page): the notice comes before the first block.
  expect(
    notice.compareDocumentPosition(heroBlock()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.getByText("23.45")).toBeInTheDocument();
  expect(screen.queryByText(/沒有網路連線/)).not.toBeInTheDocument();
});

test("[STOCK-R3.2] removes the notice when the retry succeeds", async () => {
  await showRefreshingDetails();
  await failNextRefresh();
  canReachPrices = true;
  price = 23.55;
  await clickRetryPrice();
  expect(screen.queryByText(STALE_PRICE_NOTICE)).not.toBeInTheDocument();
  expect(screen.getByText("23.55")).toBeInTheDocument();
});

test("[STOCK-R3.3] removes the notice when a later refresh succeeds", async () => {
  await showRefreshingDetails();
  await failNextRefresh();
  canReachPrices = true;
  price = 23.55;
  await advanceFakeTime(30_000);
  expect(screen.queryByText(STALE_PRICE_NOTICE)).not.toBeInTheDocument();
  expect(screen.getByText("23.55")).toBeInTheDocument();
});

test("[STOCK-R3.4] keeps the notice when the retry fails too", async () => {
  await showRefreshingDetails();
  await failNextRefresh();
  await clickRetryPrice();
  expect(screen.getByText(STALE_PRICE_NOTICE)).toBeInTheDocument();
  expect(screen.getByText("23.45")).toBeInTheDocument();
});

test("[ACCT-R18.16] shows the new price 2 seconds after the network is back", async () => {
  mockViewport(DESKTOP);
  render(
    <Provider store={store}>
      <TestRouter initialEntries={["/market/2330"]}>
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
      </TestRouter>
    </Provider>,
  );
  await advanceFakeTime(0);
  expect(screen.getByText("23.45")).toBeInTheDocument();

  network.setOnline(false);
  price = 23.55;
  await advanceFakeTime(60_000);
  expect(screen.getByRole("status")).toHaveTextContent("沒有網路連線");
  network.setOnline(true);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  await advanceFakeTime(1999);
  expect(screen.getByText("23.45")).toBeInTheDocument();
  await advanceFakeTime(1);
  expect(screen.getByText("23.55")).toBeInTheDocument();
});

let navigateInTest: NavigateFunction;

function CaptureNavigate() {
  navigateInTest = useNavigate();
  return null;
}

function LocationDisplay() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function renderDetails(path: string): void {
  render(
    <Provider store={store}>
      <TestRouter initialEntries={[path]}>
        <CaptureNavigate />
        <LocationDisplay />
        <Routes>
          <Route path="/market/:sid" element={<Details />} />
          <Route path="/market/holding/:sid" element={<Details />} />
          <Route path="/market/favorites/:sid" element={<Details />} />
          <Route path="*" element={null} />
        </Routes>
      </TestRouter>
    </Provider>,
  );
}

async function showStandardDetails(
  path: string,
  chartMode: StockDetailChartMode,
  viewport: Viewport = DESKTOP,
): Promise<ReturnType<typeof mockViewport>> {
  const mockedViewport = mockViewport(viewport);
  await store.dispatch(fetchAccountInfo());
  store.dispatch(changeStockDetailChartMode(chartMode));
  sendRequest.mockClear();
  renderDetails(path);
  await advanceFakeTime(0);
  return mockedViewport;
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
  await advanceFakeTime(0);
}

async function selectChartRange(name: string): Promise<void> {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("tab", { name }));
  await advanceFakeTime(0);
}

test("[MKT-R12.2] refreshes the price and intraday prices without fetching closes", async () => {
  await showStandardDetails("/market/2330", "intraday");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 1, closes: 0 });

  await advanceFakeTime(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 2, intraday: 2, closes: 0 });
  await advanceFakeTime(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 3, closes: 0 });
});

test("[MKT-R12.3] fetches closes once and refreshes only the price", async () => {
  await showStandardDetails("/market/2330", "1M");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 0, closes: 1 });

  await advanceFakeTime(60_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 1 });
  await selectChartRange("1Y");
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 1 });
});

test("[MKT-R12.4] fetches what each selected range draws", async () => {
  await showStandardDetails("/market/2330", "intraday");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 1, closes: 0 });

  await selectChartRange("1M");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 1, closes: 1 });
  await selectChartRange("今日");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 2, closes: 1 });
});

test("[MKT-R12.5] fetches closes again with the next price refresh after a failure", async () => {
  canFetchClosePrices = false;
  await showStandardDetails("/market/2330", "1M");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 0, closes: 1 });

  canFetchClosePrices = true;
  await advanceFakeTime(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 2, intraday: 0, closes: 2 });
  await advanceFakeTime(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 2 });
});

test("refreshes the price after the network is back when the stock changes meanwhile", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  network.setOnline(false);
  await advanceFakeTime(1000);
  network.setOnline(true);
  await advanceFakeTime(1000);
  await switchToStock("2454");
  expect(countStockRequests("2454").price).toBe(1);

  await advanceFakeTime(1000);

  expect(countStockRequests("2454").price).toBe(2);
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

test("[MKT-R12.10] fetches closes again when a stay reaches the next day", async () => {
  // Wednesday 2026-10-21, 23:59:40 in Taiwan.
  vi.setSystemTime(new Date("2026-10-21T15:59:40Z"));
  await showStandardDetails("/market/2330", "1M");
  expect(countStockRequests("2330")).toEqual({ price: 1, intraday: 0, closes: 1 });

  await advanceFakeTime(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 2, intraday: 0, closes: 2 });
  await advanceFakeTime(30_000);
  expect(countStockRequests("2330")).toEqual({ price: 3, intraday: 0, closes: 2 });
});

function makeTradeRecord(sid: string, id = 1): TradeRecord {
  return {
    id,
    deal_time: "2024-01-02",
    sid,
    company_name: STOCK_NAMES[sid] ?? sid,
    deal_price: 500,
    deal_quantity: 1000,
    handling_fee: 0,
  };
}

function makeBuys(sidToLots: {
  [sid: string]: [shares: number, price: number][];
}): TradeRecord[] {
  return Object.entries(sidToLots)
    .flatMap(([sid, lots]) => lots.map((lot) => [sid, ...lot] as const))
    .map(([sid, shares, price], index) => ({
      ...makeTradeRecord(sid, index + 1),
      deal_quantity: shares,
      deal_price: price,
    }));
}

function putRecords(tradeRecords: TradeRecord[]): void {
  putCashDividendRecords([]);
  putTradeRecords(tradeRecords);
}

// The store drops a result whose request it never saw start, so the request starts first.
function putTradeRecords(tradeRecords: TradeRecord[]): void {
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("request", "1"));
    store.dispatch(fetchAllTradeRecords.fulfilled(tradeRecords, "request", "1"));
  });
}

function failTradeRecords(): void {
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("request", "1"));
    store.dispatch(
      fetchAllTradeRecords.rejected(new Error("Failed to fetch"), "request", "1"),
    );
  });
}

function putCashDividendRecords(records: CashDividendRecord[]): void {
  act(() => {
    store.dispatch(fetchAllCashDividendRecords.pending("dividends"));
    store.dispatch(fetchAllCashDividendRecords.fulfilled(records, "dividends"));
  });
}

function putTradePlans(plans: TradePlan[]): void {
  act(() => {
    store.dispatch(fetchAllTradePlans.pending("plans"));
    store.dispatch(fetchAllTradePlans.fulfilled(plans, "plans"));
  });
}

/** `records` are in the order the user added them. */
function putTradeRecordsOf2330(
  records: { dealTime: string; price: number; shares: number; fee?: number }[],
): void {
  putRecords(
    records.map(({ dealTime, price, shares, fee = 0 }, index) => ({
      ...makeTradeRecord("2330", index + 1),
      deal_time: dealTime,
      deal_price: price,
      deal_quantity: shares,
      handling_fee: fee,
    })),
  );
}

// DollarSign draws its 「$」 in CSS, which tests do not load, so the 「$」 is checked
// as the DollarSign element right before the number.
function expectDollars(label: string, amount: string): void {
  const block = getByCombinedText(`${label}${amount}`);
  const dollarSign = block.getElementsByClassName(dollarSignStyles.main)[0];
  expect(dollarSign?.nextSibling?.textContent).toBe(amount);
}

function heroBlock(): HTMLElement {
  return screen.getByRole("region", { name: "台積電" });
}

// The line beside the range options, where STOCK-R5 shows the range change.
function rangeCaption(hero: HTMLElement): Element | null {
  return hero.querySelector(`.${priceStyles.chart_caption}`);
}

test("[STOCK-R1.1] shows the same details at all three addresses", async () => {
  const pageTexts: string[] = [];
  for (const path of [
    "/market/2330",
    "/market/holding/2330",
    "/market/favorites/2330",
  ]) {
    const route = matchRoutes(appRoutes, path)?.at(-1)?.route;
    expect(route?.element).toHaveProperty("props", { name: "Details" });
    await showStandardDetails(path, "intraday");
    expect(heroBlock()).toHaveTextContent("台積電");
    pageTexts.push(
      screen
        .getAllByRole("region")
        .map((region) => region.textContent)
        .join("|"),
    );
    cleanup();
  }
  expect(new Set(pageTexts).size).toBe(1);
});

test("[STOCK-R2.1] writes a rise with an up arrow", async () => {
  priceChange = 0.45;
  tradedShares = 1_235_000;
  quoteDate = "2026-10-21";
  switchToTimeZoneWestOfUtc();
  await showStandardDetails("/market/2330", "intraday");
  const hero = heroBlock();
  expect(within(hero).getByRole("heading", { name: "台積電" })).toBeInTheDocument();
  expect(hero).toHaveTextContent("2330");
  expect(hero).toHaveTextContent("23.45");
  expect(hero).toHaveTextContent("▲0.45 (1.96%)");
  expect(hero).toHaveTextContent("成交 1,235 張");
  expect(hero).toHaveTextContent("行情日期 2026/10/21 (三)");
  await selectChartRange("1M");
  expect(heroBlock()).toHaveTextContent("行情日期 2026/10/21 (三)");
});

test("[STOCK-R2.2] writes a fall with a down arrow", async () => {
  priceChange = -0.45;
  await showStandardDetails("/market/2330", "intraday");
  expect(heroBlock()).toHaveTextContent("23.45");
  expect(heroBlock()).toHaveTextContent("▼0.45 (1.88%)");
});

test("writes a four-digit price with a thousands separator", async () => {
  price = 1085;
  await showStandardDetails("/market/2330", "intraday");
  expect(heroBlock()).toHaveTextContent("1,085");
});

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
  quoteDate = null;
  await showStandardDetails("/market/1101", "intraday");
  expect(screen.getByText("0.00 (--)")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "1101" })).toHaveTextContent("行情日期 --");
});

test("[STOCK-R6.1] summarizes a holding", async () => {
  price = 600;
  await showStandardDetails("/market/2330", "intraday");
  // HOLD-R2 and HOLD-R3 compute these from the scenario's one buy of 1,000 shares at 500.
  putRecords(makeBuys({ "2330": [[1000, 500]] }));
  expectDollars("現金投入", "500,000");
  expectDollars("市值", "600,000");
  // The unit is a separate element with no space before it.
  expect(getByCombinedText("庫存1張")).toBeInTheDocument();
  expectDollars("平均成本", "500");
  expect(getByCombinedText("實現損益$0")).toBeInTheDocument();
  expect(getByCombinedText("未實現損益+$100,000+20.00%")).toBeInTheDocument();
});

test("keeps the summary of a known price while the price request is pending", async () => {
  price = 600;
  await showStandardDetails("/market/holding/2330", "intraday");
  putRecords(makeBuys({ "2330": [[1000, 500]] }));
  const answer = sendRequest.getMockImplementation();
  sendRequest.mockImplementation((endpoint: string) =>
    endpoint.startsWith("market/current-stock-info")
      ? new Promise(() => {})
      : answer?.(endpoint),
  );

  await switchToStock("2317");
  await switchToStock("2330");
  expectDollars("市值", "600,000");
  expect(getByCombinedText("未實現損益+$100,000+20.00%")).toBeInTheDocument();
});

test("[HOLD-R2.1] takes a sale out of the earliest buys first", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-02-01", price: 120, shares: 1000 },
    { dealTime: "2024-03-01", price: 130, shares: -1500 },
  ]);
  expect(getByCombinedText("庫存500股")).toBeInTheDocument();
  expectDollars("現金投入", "60,000");
  expectDollars("平均成本", "120");
});

test("[HOLD-R2.2] orders trades by their dates, not by when they were added", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  putTradeRecordsOf2330([
    { dealTime: "2024-02-01", price: 120, shares: 1000 },
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-03-01", price: 130, shares: -1000 },
  ]);
  expectDollars("平均成本", "120");
});

test("[HOLD-R2.3] orders the buys of one day by when they were added", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-01-02", price: 110, shares: 1000 },
    { dealTime: "2024-01-03", price: 120, shares: -1000 },
  ]);
  expectDollars("平均成本", "110");
});

test("[HOLD-R2.4] orders the records by the new date without a reload", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  putTradeRecordsOf2330([
    { dealTime: "2024-01-05", price: 100, shares: 1000 },
    { dealTime: "2024-01-02", price: 110, shares: 1000 },
    { dealTime: "2024-01-10", price: 120, shares: -1000 },
  ]);
  const editedRecord = {
    ...store.getState().tradeRecord.tradeRecords.find((record) => record.id === 1),
    deal_time: "2024-01-02",
  };
  const answer = sendRequest.getMockImplementation();
  sendRequest.mockImplementation((endpoint: string, method: string) =>
    endpoint === "trade-records/1" && method === "post"
      ? editedRecord
      : answer?.(endpoint),
  );

  await act(() =>
    store.dispatch(
      updateRecord({
        id: 1,
        deal_time: "2024-01-02",
        sid: "2330",
        deal_price: 100,
        deal_quantity: 1000,
        handling_fee: 0,
      }),
    ),
  );
  expectDollars("平均成本", "110");
});

test("[HOLD-R2.5] covers the shares sold beyond the inventory with the next buy", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000 },
    { dealTime: "2024-02-01", price: 130, shares: -1500 },
    { dealTime: "2024-03-01", price: 120, shares: 1000 },
  ]);
  expect(getByCombinedText("庫存500股")).toBeInTheDocument();
  expectDollars("現金投入", "60,000");
  expectDollars("平均成本", "120");
});

test("[HOLD-R3.2, HOLD-R4.4, HOLD-R10.3] summarizes shares sold beyond every buy", async () => {
  price = 600;
  await showStandardDetails("/market/2330", "intraday");
  putTradeRecordsOf2330([{ dealTime: "2024-01-02", price: 600, shares: -500 }]);
  expectDollars("現金投入", "0");
  expectDollars("市值", "0");
  expect(getByCombinedText("庫存不足 500股")).toBeInTheDocument();
  expect(getByCombinedText("平均成本--")).toBeInTheDocument();
});

test("[HOLD-R3.1] leaves the handling fee out of the cash invested", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  putTradeRecordsOf2330([
    { dealTime: "2024-01-02", price: 100, shares: 1000, fee: 142 },
  ]);
  expectDollars("現金投入", "100,000");
  expectDollars("平均成本", "100");
});

test("[STOCK-R6.2] offers a new trade record for a stock with no records", async () => {
  mockViewport(PHONE_PORTRAIT);
  renderDetails("/market/2454");
  await advanceFakeTime(0);
  putRecords([]);
  const summary = screen.getByRole("region", { name: "投資摘要" });
  for (const label of [
    "現金投入",
    "市值",
    "庫存",
    "平均成本",
    "實現損益",
    "年化報酬率",
  ]) {
    expect(within(summary).queryByText(label)).not.toBeInTheDocument();
  }

  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(within(summary).getByRole("button", { name: "新增交易紀錄" }));
  expect(screen.getByTestId("location")).toHaveTextContent(
    "/records/trade/new?sid=2454",
  );
});

test("rounds an average cost to two decimals", async () => {
  await showStandardDetails("/market/2330", "intraday");
  // HOLD-R3 computes these from the scenario's buys: 1,000 shares at 500 and 2,000 at 505.5.
  putRecords(
    makeBuys({
      "2330": [
        [1000, 500],
        [2000, 505.5],
      ],
    }),
  );
  expectDollars("平均成本", "503.67");
});

test("[STOCK-R6.3] puts the sign of a realized gain or loss before the dollar sign", async () => {
  await showStandardDetails("/market/2330", "intraday");
  // PERF-R11 computes these gains from the scenario's trades: (503 - 500) × 1,000 and
  // (99 - 100) × 1,000.
  putRecords([
    { ...makeTradeRecord("2330", 1), deal_price: 500 },
    { ...makeTradeRecord("2330", 2), deal_price: 503, deal_quantity: -1000 },
    { ...makeTradeRecord("2317", 3), deal_price: 100 },
    { ...makeTradeRecord("2317", 4), deal_price: 99, deal_quantity: -1000 },
  ]);
  expect(getByCombinedText("實現損益+$3,000")).toBeInTheDocument();
  expectSoldOut();

  await switchToStock("2317");
  expect(getByCombinedText("實現損益-$1,000")).toBeInTheDocument();
  expectSoldOut();
});

function expectSoldOut(): void {
  expect(getByCombinedText("庫存0股")).toBeInTheDocument();
  expect(getByCombinedText("平均成本--")).toBeInTheDocument();
  expect(screen.queryByText("未實現損益")).not.toBeInTheDocument();
}

test("[STOCK-R6.4] writes -- for the unrealized gain of a holding with no price", async () => {
  price = 0;
  await showStandardDetails("/market/2330", "intraday");
  putRecords(makeBuys({ "2330": [[500, 600]] }));
  expect(getByCombinedText("未實現損益----")).toBeInTheDocument();
});

test("[STOCK-R6.5] writes -- for the unrealized rate when nothing was invested", async () => {
  price = 600;
  await showStandardDetails("/market/2330", "intraday");
  putRecords(makeBuys({ "2330": [[1000, 0]] }));
  expect(getByCombinedText("未實現損益+$600,000--")).toBeInTheDocument();
});

const SUMMARY_LABELS = [
  "未實現損益",
  "市值",
  "現金投入",
  "庫存",
  "平均成本",
  "實現損益",
  "年化報酬率",
];

test("[STOCK-R6.6] shows no numbers before the records load", async () => {
  await showStandardDetails("/market/2330", "intraday");
  putCashDividendRecords([]);
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("request", "1"));
  });
  const summary = screen.getByRole("region", { name: "投資摘要" });
  for (const label of SUMMARY_LABELS) {
    expect(within(summary).queryByText(label)).not.toBeInTheDocument();
  }
  expect(
    within(summary).queryByText(/還沒有這檔股票的交易紀錄/),
  ).not.toBeInTheDocument();
  expect(within(summary).queryByRole("button", { name: "新增交易紀錄" })).toBeNull();
});

test("[STOCK-R6.7] says the records failed to load", async () => {
  await showStandardDetails("/market/2330", "intraday");
  putCashDividendRecords([]);
  failTradeRecords();
  const summary = screen.getByRole("region", { name: "投資摘要" });
  expect(summary).toHaveTextContent("無法取得你的紀錄。");
  for (const label of SUMMARY_LABELS) {
    expect(within(summary).queryByText(label)).not.toBeInTheDocument();
  }
  expect(
    within(summary).queryByText(/還沒有這檔股票的交易紀錄/),
  ).not.toBeInTheDocument();
  expect(within(summary).queryByRole("button", { name: "新增交易紀錄" })).toBeNull();
});

test("[STOCK-R5.6] shows the range change beside the range options", async () => {
  vi.setSystemTime(new Date("2026-10-24T10:00:00+08:00"));
  price = 22;
  quoteDate = "2026-10-23";
  closes = [
    { date: "2026-10-21", price: 20 },
    { date: "2026-10-22", price: 20.5 },
    { date: "2026-10-23", price: 22 },
  ];
  await showStandardDetails("/market/2330", "1M");
  expect(rangeCaption(heroBlock())).toHaveTextContent("▲2.00 (10.00%)");

  await selectChartRange("今日");
  // This range change has a percentage, so any 「%」 left means it is still shown.
  expect(rangeCaption(heroBlock())).not.toHaveTextContent(/%/);
});

test("[STOCK-R5.7] shows no range change without closes", async () => {
  vi.setSystemTime(new Date("2026-10-24T10:00:00+08:00"));
  price = 0;
  quoteDate = null;
  await showStandardDetails("/market/1101", "1M");
  expect(
    rangeCaption(screen.getByRole("region", { name: "1101" })),
  ).toBeEmptyDOMElement();
  // The page shows this in place of the chart, so it draws no points.
  expect(screen.getByText("目前沒有歷史價格資料")).toBeInTheDocument();
});

test("[STOCK-R5.9] draws no points when the last trading day is before the range", async () => {
  vi.setSystemTime(new Date("2026-10-21T10:30:00+08:00"));
  delistedSids = ["2888"];
  price = 11.8;
  quoteDate = "2026-08-20";
  closes = [
    { date: "2026-08-19", price: 11.7 },
    { date: "2026-08-20", price: 11.8 },
  ];
  await showStandardDetails("/market/2888", "1M");
  expect(
    rangeCaption(screen.getByRole("region", { name: "2888" })),
  ).toBeEmptyDOMElement();
  // The page shows this in place of the chart, so it draws no points.
  expect(screen.getByText("目前沒有歷史價格資料")).toBeInTheDocument();
});

const chartModeTabs = (): string[] =>
  within(screen.getByRole("tablist", { name: "走勢區間" }))
    .getAllByRole("tab")
    .map((tab) => tab.textContent ?? "");

const selectedChartMode = (): string | null =>
  within(screen.getByRole("tablist", { name: "走勢區間" })).getByRole("tab", {
    selected: true,
  }).textContent;

test("[STOCK-R5.10] shows 1M for a delisted stock and keeps 今日 for the next one", async () => {
  delistedSids = ["2888"];
  await showStandardDetails("/market/holding/2330", "intraday");
  expect(selectedChartMode()).toBe("今日");

  await switchToStock("2888");
  expect(chartModeTabs()).toEqual(["1M", "1Q", "1Y"]);
  expect(selectedChartMode()).toBe("1M");

  await switchToStock("2330");
  expect(selectedChartMode()).toBe("今日");
});

async function clickLink(name: string): Promise<void> {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("link", { name: new RegExp(`^${name}`) }));
  // The row shows its ripple before it opens the page.
  act(() => endRipples());
}

test("[STOCK-R8.1] opens the stock's records", async () => {
  await showStandardDetails("/market/2330", "intraday");
  await clickLink("歷史紀錄");
  expect(screen.getByTestId("location")).toHaveTextContent(/^\/records\?sid=2330$/);
});

test("[STOCK-R8.2] opens the stock's trade plans", async () => {
  await showStandardDetails("/market/2330", "intraday");
  await clickLink("買賣計畫");
  expect(screen.getByTestId("location")).toHaveTextContent(/^\/plans\?sid=2330$/);
});

function makePlan(sid: string, id: number): TradePlan {
  return {
    id,
    sid,
    company_name: STOCK_NAMES[sid] ?? sid,
    plan_type: "buy",
    target_price: 500,
    target_quantity: 1000,
  };
}

function makeDividend(sid: string, id: number): CashDividendRecord {
  return {
    id,
    deal_time: "2024-07-01",
    sid,
    company_name: STOCK_NAMES[sid] ?? sid,
    cash_dividend: 1000,
  };
}

function linkRow(name: string): HTMLElement {
  return screen.getByRole("link", { name: new RegExp(`^${name}`) });
}

test("[STOCK-R8.3] counts the stock's records and plans", async () => {
  await showStandardDetails("/market/holding/2330", "intraday");
  const records = [1, 2, 3].map((id) => makeTradeRecord("2330", id));
  putCashDividendRecords([makeDividend("2330", 1)]);
  putTradeRecords(records);
  putTradePlans([makePlan("2330", 1), makePlan("2330", 2)]);
  expect(linkRow("歷史紀錄")).toHaveTextContent("4 筆");
  expect(linkRow("買賣計畫")).toHaveTextContent("2 個");

  await switchToStock("2454");
  expect(linkRow("歷史紀錄")).toHaveTextContent("尚無紀錄");
  expect(linkRow("買賣計畫")).toHaveTextContent("尚無計畫");
});

test("[STOCK-R8.4] adds a trade record of the stock in the wide layout", async () => {
  price = 600;
  await showStandardDetails("/market/2330", "intraday");
  putRecords(makeBuys({ "2330": [[1000, 500]] }));
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const records = screen.getByRole("region", { name: "紀錄與計畫" });
  await user.click(within(records).getByRole("button", { name: "新增交易紀錄" }));
  const editor = screen.getByRole("dialog", { name: "新增交易紀錄" });
  await advanceFakeTime(0);
  expect(within(editor).getByRole("button", { name: "台積電2330更換" })).toBeVisible();
});

test("[STOCK-R8.5] shows no counts before the records and plans load", async () => {
  await showStandardDetails("/market/2330", "intraday");
  putTradeRecords([1, 2, 3].map((id) => makeTradeRecord("2330", id)));
  expect(linkRow("歷史紀錄")).not.toHaveTextContent(/3 筆|尚無紀錄/);
  expect(linkRow("買賣計畫")).not.toHaveTextContent("尚無計畫");
  const records = screen.getByRole("region", { name: "紀錄與計畫" });
  expect(within(records).queryByRole("button", { name: "新增交易紀錄" })).toBeNull();
});

test("[STOCK-R8.6] says the record count failed to load", async () => {
  await showStandardDetails("/market/2330", "intraday");
  putTradePlans([makePlan("2330", 1), makePlan("2330", 2)]);
  putCashDividendRecords([]);
  failTradeRecords();
  expect(linkRow("歷史紀錄")).toHaveTextContent("無法取得");
  expect(linkRow("歷史紀錄")).not.toHaveTextContent("尚無紀錄");
  expect(linkRow("買賣計畫")).toHaveTextContent("2 個");
  const records = screen.getByRole("region", { name: "紀錄與計畫" });
  expect(within(records).queryByRole("button", { name: "新增交易紀錄" })).toBeNull();
});

test("loads the trade plans again after they fail", async () => {
  await showStandardDetails("/market/2330", "intraday");
  act(() => {
    store.dispatch(fetchAllTradePlans.pending("plans"));
    store.dispatch(fetchAllTradePlans.rejected(new Error("Failed to fetch"), "plans"));
  });
  expect(linkRow("買賣計畫")).toHaveTextContent("無法取得");
  const answer = sendRequest.getMockImplementation();
  sendRequest.mockImplementation(async (endpoint: string, ...rest: unknown[]) =>
    endpoint === "trade-plans"
      ? { data: [makePlan("2330", 1)] }
      : answer?.(endpoint, ...rest),
  );
  const records = screen.getByRole("region", { name: "紀錄與計畫" });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(within(records).getByRole("button", { name: "重試" }));
  await advanceFakeTime(0);
  expect(linkRow("買賣計畫")).toHaveTextContent("1 個");
  expect(within(records).queryByRole("button", { name: "重試" })).toBeNull();
});

function makeCompanyInfo(sid: string, materialFacts: MaterialFact[], note = "") {
  return {
    sid,
    company_name: STOCK_NAMES[sid] ?? sid,
    business: `${STOCK_NAMES[sid] ?? sid}的主要經營業務`,
    note,
    material_facts: materialFacts,
  };
}

// One fact a day at 14:30 Taiwan time, from October 16 to `lastDay`, newest last.
function makeFacts(count: number, lastDay = 20): MaterialFact[] {
  return Array.from({ length: count }, (_, index) => {
    const day = lastDay - count + 1 + index;
    return {
      // As Django writes an aware time: in UTC, 14:30 in Taiwan.
      date_time: `2026-10-${day}T06:30:00Z`,
      title: `10 月 ${day} 日的重大消息`,
      description: "第一行說明\n第二行說明",
    };
  });
}

function companyBlock(): HTMLElement {
  return screen.getByRole("region", { name: "公司與重大消息" });
}

function listedFactTitles(): string[] {
  return within(companyBlock())
    .queryAllByRole("button", { name: /重大消息$/ })
    .map((button) => button.textContent?.match(/10 月 \d+ 日/)?.[0] ?? "");
}

test("[STOCK-R9.1] lists the business and the newest three material facts", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(5));
  await showStandardDetails("/market/6488", "intraday");
  expect(companyBlock()).toHaveTextContent("環球晶的主要經營業務");
  expect(listedFactTitles()).toEqual(["10 月 20 日", "10 月 19 日", "10 月 18 日"]);
});

test("[STOCK-R9.2] says the company data failed to load", async () => {
  companyInfoOf = () => {
    throw new TypeError("Failed to fetch");
  };
  await showStandardDetails("/market/2330", "intraday");
  expect(companyBlock()).toHaveTextContent("無法取得公司資料。");
  expect(companyBlock()).not.toHaveTextContent("主要經營業務");
  expect(companyBlock()).not.toHaveTextContent("目前沒有");
  expect(listedFactTitles()).toEqual([]);
});

test("moves focus to the first fact 顯示全部 reveals", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(5));
  await showStandardDetails("/market/6488", "intraday");
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(
    within(companyBlock()).getByRole("button", { name: "顯示全部 5 則" }),
  );
  const facts = within(companyBlock()).getAllByRole("button", { name: /重大消息$/ });
  expect(facts[3]).toHaveFocus();
});

test("[STOCK-R10.1] lists every material fact after 顯示全部", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(5));
  await showStandardDetails("/market/6488", "intraday");
  expect(listedFactTitles()).toEqual(["10 月 20 日", "10 月 19 日", "10 月 18 日"]);

  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(
    within(companyBlock()).getByRole("button", { name: "顯示全部 5 則" }),
  );
  expect(listedFactTitles()).toEqual([
    "10 月 20 日",
    "10 月 19 日",
    "10 月 18 日",
    "10 月 17 日",
    "10 月 16 日",
  ]);
  expect(within(companyBlock()).queryByRole("button", { name: /顯示全部/ })).toBeNull();
});

test("[STOCK-R10.2] opens one material fact", async () => {
  switchToTimeZoneWestOfUtc();
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(1));
  await showStandardDetails("/market/6488", "intraday");
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(
    within(companyBlock()).getByRole("button", { name: /10 月 20 日的重大消息/ }),
  );
  // The row shows its ripple before it opens the window.
  act(() => endRipples());
  const factWindow = screen.getByRole("dialog", { name: "重大消息" });
  expect(factWindow).toHaveTextContent("10 月 20 日的重大消息");
  expect(factWindow).toHaveTextContent("2026/10/20 14:30:00");
  expect(within(factWindow).getByText("第一行說明")).toBeInTheDocument();
  expect(within(factWindow).getByText("第二行說明")).toBeInTheDocument();
});

test("[STOCK-R10.3] keeps every material fact after the note is saved", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(5));
  await showStandardDetails("/market/6488", "intraday");
  echoSavedNote();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(within(noteBlock()).getByRole("button", { name: "寫筆記" }));
  const editor = screen.getByRole("dialog");
  await user.type(within(editor).getByRole("textbox"), "等法說會");
  await user.click(within(editor).getByRole("button", { name: "新增筆記" }));
  await advanceFakeTime(0);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(listedFactTitles()).toEqual(["10 月 20 日", "10 月 19 日", "10 月 18 日"]);
  await user.click(
    within(companyBlock()).getByRole("button", { name: "顯示全部 5 則" }),
  );
  expect(listedFactTitles()).toHaveLength(5);
});

test("[STOCK-R10.4] has no 顯示全部 for three material facts", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(3));
  await showStandardDetails("/market/6488", "intraday");
  expect(listedFactTitles()).toHaveLength(3);
  expect(within(companyBlock()).queryByRole("button", { name: /顯示全部/ })).toBeNull();
});

test("[STOCK-R10.5] lists the newest three again on the next stock", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, makeFacts(6));
  await showStandardDetails("/market/holding/6488", "intraday");
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(
    within(companyBlock()).getByRole("button", { name: "顯示全部 6 則" }),
  );
  expect(listedFactTitles()).toHaveLength(6);

  await switchToStock("2330");
  expect(listedFactTitles()).toHaveLength(3);
  expect(
    within(companyBlock()).getByRole("button", { name: "顯示全部 6 則" }),
  ).toBeVisible();
});

// The 持股 tab lists by market value, high to low: 台積電, 聯發科, 鴻海.
async function showHolding(path: string, viewport?: Viewport): Promise<void> {
  price = 100;
  await Promise.all(
    ["2330", "2454", "2317"].map((sid) => store.dispatch(fetchSingleStockInfo(sid))),
  );
  await showStandardDetails(path, "intraday", viewport);
  putRecords(
    makeBuys({ "2330": [[3000, 100]], "2454": [[2000, 100]], "2317": [[1000, 100]] }),
  );
}

test("[STOCK-R16.5] switches with the mouse in the narrow layout", async () => {
  await showHolding("/market/holding/2330", {
    width: 1280,
    height: 450,
    canHover: true,
  });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(
    within(screen.getByRole("banner")).getByRole("button", { name: "下一檔" }),
  );
  expect(screen.getByTestId("location")).toHaveTextContent(/^\/market\/holding\/2454$/);
});

test("[STOCK-R16.8] shows the stock's place and disables 下一檔 on the last one", async () => {
  await showHolding("/market/holding/2317");
  const header = screen.getByRole("banner");
  expect(header).toHaveTextContent("3 / 3");
  expect(within(header).getByRole("button", { name: "下一檔" })).toBeDisabled();
  expect(within(header).getByRole("button", { name: "上一檔" })).toBeEnabled();
});

test("[STOCK-R16.3] goes back to the market page after switching", async () => {
  // The user opened 台積電 from the market page's 持股 tab.
  store.dispatch(changeMarketPageSubpage("holding"));
  price = 100;
  await Promise.all(
    ["2330", "2454", "2317"].map((sid) => store.dispatch(fetchSingleStockInfo(sid))),
  );
  mockViewport(DESKTOP);
  await store.dispatch(fetchAccountInfo());
  store.dispatch(changeStockDetailChartMode("intraday"));
  render(
    <Provider store={store}>
      <TestRouter initialEntries={["/market", "/market/holding/2330"]}>
        <LocationDisplay />
        <Routes>
          <Route path="/market/holding/:sid" element={<Details />} />
          <Route path="*" element={null} />
        </Routes>
      </TestRouter>
    </Provider>,
  );
  await advanceFakeTime(0);
  putRecords(
    makeBuys({ "2330": [[3000, 100]], "2454": [[2000, 100]], "2317": [[1000, 100]] }),
  );
  // The memory router keeps its history apart from the browser's, whose index tells
  // the back button that a page comes before this one.
  const historyState = vi
    .spyOn(window.history, "state", "get")
    .mockReturnValue({ idx: 1 });
  onTestFinished(() => historyState.mockRestore());
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const header = screen.getByRole("banner");
  await user.click(within(header).getByRole("button", { name: "下一檔" }));
  expect(screen.getByTestId("location")).toHaveTextContent(/^\/market\/holding\/2454$/);
  await user.click(within(header).getByRole("button", { name: "返回" }));
  await advanceFakeTime(0);
  expect(screen.getByTestId("location")).toHaveTextContent(/^\/market$/);
  // The market page opens on the tab the store remembers, which switching left alone.
  expect(store.getState().mainPage.marketPageSubpageName).toBe("holding");
});

function noteBlock(): HTMLElement {
  return screen.getByRole("region", { name: "筆記" });
}

function echoNote(request: { sid: string; note: string }) {
  return {
    company_name: STOCK_NAMES[request.sid] ?? request.sid,
    business: "",
    ...request,
  };
}

// Answers the note's save with the note the request sends, as the server does.
function echoSavedNote(): void {
  const answer = sendRequest.getMockImplementation();
  sendRequest.mockImplementation(
    async (endpoint: string, method?: string, body?: string) =>
      endpoint.startsWith("stock-memo/") && method === "post"
        ? echoNote(JSON.parse(body ?? "{}") as { sid: string; note: string })
        : answer?.(endpoint, method, body),
  );
}

function toastTexts(): string[] {
  return store.getState().toast.toasts.map((toast) => toast.text);
}

async function saveNoteThroughEditor(
  user: ReturnType<typeof userEvent.setup>,
  openLabel: string,
  note: string,
  saveLabel: string,
): Promise<void> {
  await user.click(within(noteBlock()).getByRole("button", { name: openLabel }));
  const field = within(screen.getByRole("dialog")).getByRole("textbox");
  await user.clear(field);
  if (note) await user.type(field, note);
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: saveLabel }),
  );
  await advanceFakeTime(0);
}

test("[STOCK-R14.1] saves a new note without its surrounding spaces", async () => {
  await showStandardDetails("/market/2330", "intraday");
  echoSavedNote();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await saveNoteThroughEditor(user, "寫筆記", "  等法說會  ", "新增筆記");
  expect(sendRequest).toHaveBeenCalledWith(
    "stock-memo/2330",
    "post",
    JSON.stringify({ sid: "2330", note: "等法說會" }),
    { isUserAction: true },
  );
  expect(toastTexts()).toContain("筆記已更新");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("keeps the note being typed when the window narrows to one column", async () => {
  const { resize } = await showStandardDetails("/market/2330", "intraday", {
    width: 1700,
    height: 900,
  });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(within(noteBlock()).getByRole("button", { name: "寫筆記" }));
  await user.type(within(screen.getByRole("dialog")).getByRole("textbox"), "等法說會");
  const sectionBefore = screen.getByRole("region", { name: "筆記", hidden: true });

  act(() => resize({ width: 1000 }));

  // The sections are in other columns now, so they mounted again.
  expect(sectionBefore).not.toBeInTheDocument();
  expect(within(screen.getByRole("dialog")).getByRole("textbox")).toHaveValue(
    "等法說會",
  );
});

test("[STOCK-R14.2] shows the changed note when the editor opens again", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, [], "等法說會");
  await showStandardDetails("/market/2330", "intraday");
  echoSavedNote();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await saveNoteThroughEditor(user, "編輯", "法說會後再加碼", "儲存筆記");
  expect(toastTexts()).toContain("筆記已更新");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(within(noteBlock()).getByRole("button", { name: "編輯" }));
  expect(within(screen.getByRole("dialog")).getByRole("textbox")).toHaveValue(
    "法說會後再加碼",
  );
});

test("[STOCK-R14.3] opens an empty editor after the note is cleared", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, [], "等法說會");
  await showStandardDetails("/market/2330", "intraday");
  echoSavedNote();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await saveNoteThroughEditor(user, "編輯", "", "儲存筆記");
  expect(screen.getByRole("dialog", { name: "清空筆記？" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "清空筆記" }));
  await advanceFakeTime(0);
  expect(toastTexts()).toContain("筆記已更新");
  await user.click(within(noteBlock()).getByRole("button", { name: "寫筆記" }));
  expect(within(screen.getByRole("dialog")).getByRole("textbox")).toHaveValue("");
});

test("[STOCK-R18.1] shows the note", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, [], "等法說會");
  await showStandardDetails("/market/2330", "intraday");
  expect(noteBlock()).toHaveTextContent("等法說會");
});

test("[STOCK-R18.2] shows the saved note", async () => {
  companyInfoOf = (sid) => makeCompanyInfo(sid, [], "等法說會");
  await showStandardDetails("/market/2330", "intraday");
  sendRequest.mockImplementationOnce(async () => ({
    sid: "2330",
    company_name: "台積電",
    business: "",
    note: "法說會後再加碼",
  }));
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(within(noteBlock()).getByRole("button", { name: "編輯" }));
  const editor = screen.getByRole("dialog");
  const field = within(editor).getByRole("textbox");
  await user.clear(field);
  await user.type(field, "法說會後再加碼");
  await user.click(within(editor).getByRole("button", { name: /儲存/ }));
  await advanceFakeTime(0);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(noteBlock()).toHaveTextContent("法說會後再加碼");
});

test("[STOCK-R18.3] offers no editing before the company data arrives", async () => {
  companyInfoOf = () => new Promise<CompanyInfo>(() => {});
  await showStandardDetails("/market/2330", "intraday");
  expect(noteBlock()).not.toHaveTextContent("還沒有筆記");
  expect(within(noteBlock()).queryByRole("button", { name: /寫筆記|編輯/ })).toBeNull();
});

test("[STOCK-R18.4] says the note failed to load", async () => {
  companyInfoOf = () => {
    throw new TypeError("Failed to fetch");
  };
  await showStandardDetails("/market/2330", "intraday");
  expect(noteBlock()).toHaveTextContent("無法取得筆記。");
  expect(noteBlock()).not.toHaveTextContent("還沒有筆記");
  expect(within(noteBlock()).queryByRole("button", { name: "寫筆記" })).toBeNull();
});

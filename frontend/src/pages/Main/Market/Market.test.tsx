import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, expect, type Mock, test, vi } from "vitest";

import { changeMarketPageSubpage } from "../../../redux/slices/MainPageSlice";
import { fakeAddToFavorites } from "../../../redux/slices/MemoSlice";
import { fetchHoldingStockInfo } from "../../../redux/slices/StockInfoSlice";
import { fetchAllTradePlans } from "../../../redux/slices/TradePlanSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { endRipples } from "../../../testing/animation";
import { advanceFakeTime } from "../../../testing/fakeTime";
import { mockNetworkStatus } from "../../../testing/network";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { StockInfo } from "../../../types/stock";
import type {
  ComputedTradeRecordState,
  TradePlan,
  TradeRecord,
} from "../../../types/trade";
import Api from "../../../utils/api";
import { ACCOUNT_DATA_CLEARED } from "../../../utils/session";
import Market from "./Market";

vi.mock("../../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
vi.mock("../../../storage/localDatabase");

// jsdom has no layout, so the tests choose whether the page has room for the table.
const layout = vi.hoisted(() => ({ hasRoomForTable: false }));
vi.mock("../../../utils/useIsWidthAtLeast", () => ({
  useIsWidthAtLeast: () => layout.hasRoomForTable,
}));

const sendRequest = Api.sendRequest as Mock;

type StockPrice = Pick<
  StockInfo,
  "sid" | "name" | "close" | "fluct_price" | "quantity" | "is_delisted"
>;

// What the price endpoint answers; `null` makes it fail as if the backend were down.
let sidToStockPrice: Record<string, StockPrice> | null;

function makeStockPrice(
  sid: string,
  name: string,
  close: number,
  fluctPrice = 0,
  quantity = 0,
): StockPrice {
  return { sid, name, close, fluct_price: fluctPrice, quantity };
}

// 2888 (新光金), delisted, at the price, change and volume of its last trading day.
const DELISTED_2888 = {
  ...makeStockPrice("2888", "新光金", 11.8, 0.1, 5_000_000),
  is_delisted: true,
};

beforeEach(() => {
  mockNetworkStatus().setOnline(true);
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
  store.dispatch(changeMarketPageSubpage("holding"));
  layout.hasRoomForTable = false;
  sidToStockPrice = { "2330": makeStockPrice("2330", "台積電", 600, 6) };
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/current-stock-info")) {
      if (sidToStockPrice === null) throw new TypeError("Failed to fetch");
      return sidToStockPrice;
    }
    return { data: [] };
  });
});

// Where a click on a row leads, since the detail page is not part of these tests.
function CurrentPath() {
  return <output aria-label="網址">{useLocation().pathname}</output>;
}

// The worker that turns trade records into holdings is not part of these tests, so
// the holdings it would compute go straight into the store.
async function showHoldings(
  heldShares: number,
  averageCost = 500,
  tradeRecords: TradeRecord[] = [],
): Promise<void> {
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={["/market"]}>
        <Market />
        <CurrentPath />
      </MemoryRouter>
    </Provider>,
  );
  await act(async () => {
    store.dispatch(fetchAllTradeRecords.pending("request", "1"));
    store.dispatch(
      fetchAllTradeRecords.fulfilled(
        makeTradeRecordState(heldShares, averageCost, tradeRecords),
        "request",
        "1",
      ),
    );
  });
}

function makeTradeRecordState(
  heldShares: number,
  averageCost = 500,
  tradeRecords: TradeRecord[] = [],
): ComputedTradeRecordState {
  return {
    tradeRecords,
    sidTradeRecordsMap: { "2330": tradeRecords },
    sidHandlingFeeMap: {},
    sidGainMap: {},
    sidYearlyGainMap: {},
    sidCashInvestedMap: { "2330": heldShares * averageCost },
    stockWarehouse: { "2330": Array<number>(heldShares).fill(averageCost) },
    totalCashInvested: heldShares * averageCost,
    grossHandlingFee: 0,
    cashInvestedChartData: [],
    tradeVolumeChartData: [],
    averageCashInvested: 0,
  };
}

test("[HOLD-R10.1] shows exactly one lot as 1 張", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(1000);
  expect(screen.getByText("庫存 1 張")).toBeInTheDocument();
});

test("[HOLD-R10.2] shows a holding that is not whole lots in 張 with decimals", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(1234);
  expect(screen.getByText("庫存 1.234 張")).toBeInTheDocument();
});

test("keeps a holding under one lot in 股", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(999);
  expect(screen.getByText("庫存 999 股")).toBeInTheDocument();
});

test("[FAV-R4.1] switches the list to the favorites", async () => {
  mockViewport(PHONE_PORTRAIT);
  sidToStockPrice = {
    "2330": makeStockPrice("2330", "台積電", 600, 6),
    "2317": makeStockPrice("2317", "鴻海", 200, -2),
    "1301": makeStockPrice("1301", "台塑", 40, 0.5),
  };
  for (const sid of ["2330", "2317", "1301"]) store.dispatch(fakeAddToFavorites(sid));
  await showHoldings(1000);

  await userEvent.click(screen.getByRole("tab", { name: "關注" }));

  expect(screen.getByRole("tab", { name: "關注" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  for (const name of ["台積電", "鴻海", "台塑"]) {
    expect(await screen.findByText(name)).toBeInTheDocument();
  }
});

const retryButtonName = "重新整理關注的股票價格";

// Leaves the 關注 tab showing 2330 at 1,000 after a failed price fetch, as FAV-R12.1
// sets up.
async function failFavoritePriceFetch(): Promise<void> {
  mockViewport(PHONE_PORTRAIT);
  sidToStockPrice = { "2330": makeStockPrice("2330", "台積電", 1000) };
  store.dispatch(fakeAddToFavorites("2330"));
  await showHoldings(1000);
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  expect(await screen.findByText("1,000")).toBeInTheDocument();

  sidToStockPrice = null;
  await userEvent.click(screen.getByRole("tab", { name: "持股" }));
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  await screen.findByRole("button", { name: retryButtonName });
}

test("[FAV-R12.1] keeps the last prices and shows the retry button", async () => {
  await failFavoritePriceFetch();
  expect(screen.getByText("1,000")).toBeInTheDocument();
});

test("[FAV-R12.2] refetches when the retry button is pressed", async () => {
  await failFavoritePriceFetch();
  sidToStockPrice = { "2330": makeStockPrice("2330", "台積電", 1010, 10) };

  await userEvent.click(screen.getByRole("button", { name: retryButtonName }));

  expect(await screen.findByText("1,010")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: retryButtonName }),
  ).not.toBeInTheDocument();
});

test("[FAV-R12.3] hides the retry button after a scheduled refresh succeeds", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await failFavoritePriceFetch();
  sidToStockPrice = { "2330": makeStockPrice("2330", "台積電", 1010, 10) };

  const refreshIntervalSeconds =
    store.getState().account.subscription.market_refresh_interval_seconds;
  await advanceFakeTime(refreshIntervalSeconds * 1000);

  expect(await screen.findByText("1,010")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: retryButtonName }),
  ).not.toBeInTheDocument();
});

// Main fetches the holdings' prices, so the tests of the 持股 tab fetch them here.
async function fetchHoldingPrices(): Promise<void> {
  await act(async () => {
    await store.dispatch(fetchHoldingStockInfo());
  });
}

function mockTableLayout(): void {
  mockViewport(DESKTOP);
  layout.hasRoomForTable = true;
}

function getTableRow(sid: string): HTMLTableRowElement {
  const row = within(screen.getByRole("table"))
    .getAllByRole("row")
    .find((tableRow) => tableRow.querySelector(`a[href$="/${sid}"]`));
  if (!(row instanceof HTMLTableRowElement)) throw new Error(`No table row for ${sid}`);
  return row;
}

// The cell of the column whose header contains `header`; 價格 and 漲跌 share one cell.
function getTableCell(sid: string, header: string): HTMLTableCellElement {
  const headers = within(screen.getByRole("table")).getAllByRole("columnheader");
  const columnIndex = headers.findIndex((cell) => cell.textContent?.includes(header));
  if (columnIndex === -1) throw new Error(`No column ${header}`);
  return getTableRow(sid).cells[columnIndex];
}

function getTableStockNames(): (string | null)[] {
  return within(screen.getByRole("table"))
    .getAllByRole("link")
    .map((link) => link.textContent);
}

function getListStockNames(tabTitle: string): string[] {
  return within(screen.getByRole("region", { name: tabTitle }))
    .getAllByRole("button")
    .map((row) => row.getAttribute("aria-label")?.split(" ")[0] ?? "");
}

async function showFavorites(...stockPrices: StockPrice[]): Promise<void> {
  sidToStockPrice = Object.fromEntries(stockPrices.map((price) => [price.sid, price]));
  for (const { sid } of stockPrices) store.dispatch(fakeAddToFavorites(sid));
  await showHoldings(1000);
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  await screen.findByText(stockPrices[0].name);
}

function makeBuyRecord(
  id: number,
  daysAgo: number,
  shares: number,
  price: number,
): TradeRecord {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const dealTime = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
  return {
    id,
    deal_time: dealTime,
    sid: "2330",
    company_name: "台積電",
    deal_price: price,
    deal_quantity: shares,
    handling_fee: 0,
  };
}

test("[HOLD-R6.1] lists a holding's numbers in the table's columns", async () => {
  mockTableLayout();
  sidToStockPrice = { "2330": makeStockPrice("2330", "台積電", 600, 6) };
  // 250,000 put in a year ago is worth 300,000 today: a 20% annual return.
  await showHoldings(500, 500, [
    makeBuyRecord(1, 365, 250, 500),
    makeBuyRecord(2, 365, 250, 500),
  ]);
  await fetchHoldingPrices();

  expect(within(getTableCell("2330", "股票")).getByRole("link")).toHaveTextContent(
    "台積電",
  );
  expect(within(getTableCell("2330", "價格")).getByText("600")).toBeInTheDocument();
  expect(
    within(getTableCell("2330", "漲跌")).getByText("▲6.00 (1.01%)"),
  ).toBeInTheDocument();
  expect(getTableCell("2330", "庫存")).toHaveTextContent("500 股");
  expect(getTableCell("2330", "市值")).toHaveTextContent(/^300,000$/u);
  expect(getTableCell("2330", "年化報酬率")).toHaveTextContent(/^\+20\.00%$/u);
  for (const name of [/成交量/u, /平均成本/u]) {
    expect(
      within(screen.getByRole("table")).queryByRole("columnheader", { name }),
    ).not.toBeInTheDocument();
  }
});

test("[HOLD-R6.2] shows -- for a holding without a price", async () => {
  mockTableLayout();
  sidToStockPrice = {};
  await showHoldings(500, 120);
  await screen.findByRole("table");

  const priceCell = getTableCell("2330", "價格");
  expect(within(priceCell).getAllByText("--")).toHaveLength(2);
  expect(getTableCell("2330", "市值")).toHaveTextContent(/^--$/u);
  expect(getTableCell("2330", "年化報酬率")).toHaveTextContent(/^--$/u);
});

test("[FAV-R10.1] lists a favorite's price, change and volume in lots", async () => {
  mockTableLayout();
  await showFavorites(makeStockPrice("2330", "台積電", 1010, 10, 3_500_000));

  expect(getTableCell("2330", "股票")).toHaveTextContent("台積電2330");
  expect(within(getTableCell("2330", "價格")).getByText("1,010")).toBeInTheDocument();
  expect(
    within(getTableCell("2330", "漲跌")).getByText("▲10.00 (1.00%)"),
  ).toBeInTheDocument();
  expect(getTableCell("2330", "成交量（張）")).toHaveTextContent(/^3,500$/u);
});

test("[HOLD-R6.3] opens a holding's details from its row once the ripple ends", async () => {
  mockTableLayout();
  await showHoldings(100);
  await fetchHoldingPrices();

  await userEvent.click(getTableCell("2330", "庫存"));
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(/^\/market$/u);

  endRipples();
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(
    /^\/market\/holding\/2330$/u,
  );
});

test("[HOLD-R6.3] opens a holding's details from its name once the ripple ends", async () => {
  mockTableLayout();
  await showHoldings(100);
  await fetchHoldingPrices();

  await userEvent.click(screen.getByRole("link", { name: "台積電" }));
  expect(document.querySelectorAll("[data-ripple]")).toHaveLength(1);
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(/^\/market$/u);

  endRipples();
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(
    /^\/market\/holding\/2330$/u,
  );
});

test("[HOLD-R6.3] opens a holding's details from its two-line row once the ripple ends", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(100);
  await fetchHoldingPrices();

  await userEvent.click(screen.getByRole("button", { name: /^台積電 2330/u }));
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(/^\/market$/u);

  endRipples();
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(
    /^\/market\/holding\/2330$/u,
  );
});

test("[HOLD-R6.4] lists a holding's numbers in two lines on the narrow layout", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(500, 120);
  await fetchHoldingPrices();

  const row = screen.getByRole("button", { name: /^台積電 2330/u });
  expect(row).toHaveTextContent(
    /^台積電2330600庫存 500 股·年化報酬率 [+-]?[\d,.]+%▲6\.00 \(1\.01%\)$/u,
  );
});

test("[FAV-R10.2] shows -- for a favorite without a price or volume", async () => {
  mockTableLayout();
  await showFavorites(makeStockPrice("3008", "大立光", 0, 0, 0));

  expect(within(getTableCell("3008", "價格")).getAllByText("--")).toHaveLength(2);
  expect(getTableCell("3008", "成交量（張）")).toHaveTextContent(/^--$/u);
});

test("[FAV-R10.8] shows -- for the volume of a delisted favorite", async () => {
  mockTableLayout();
  await showFavorites(DELISTED_2888);

  expect(getTableCell("2888", "成交量（張）")).toHaveTextContent(/^--$/u);
});

test("[FAV-R10.3] opens a favorite's details from its row once the ripple ends", async () => {
  mockTableLayout();
  await showFavorites(makeStockPrice("2330", "台積電", 1010, 10, 3_500_000));

  await userEvent.click(getTableCell("2330", "成交量（張）"));
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(/^\/market$/u);

  endRipples();
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(
    /^\/market\/favorites\/2330$/u,
  );
});

test("[FAV-R10.3] opens a favorite's details from its two-line row once the ripple ends", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showFavorites(makeStockPrice("2330", "台積電", 1010, 10, 3_500_000));

  await userEvent.click(screen.getByRole("button", { name: /^台積電 2330/u }));
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(/^\/market$/u);

  endRipples();
  expect(screen.getByRole("status", { name: "網址" })).toHaveTextContent(
    /^\/market\/favorites\/2330$/u,
  );
});

test("[FAV-R10.4] lists a favorite's numbers in two lines on the narrow layout", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showFavorites(makeStockPrice("2330", "台積電", 1010, 10, 3_500_000));

  expect(screen.getByRole("button", { name: /^台積電 2330/u })).toHaveTextContent(
    /^台積電23301,010成交量 3,500 張▲10\.00 \(1\.00%\)$/u,
  );
});

test("[FAV-R10.6] rounds a volume of 10,000 lots or more to 0.1 萬張 on the two-line rows", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showFavorites(makeStockPrice("2330", "台積電", 1000, 0, 35_500_000));

  expect(screen.getByRole("button", { name: /^台積電 2330/u })).toHaveTextContent(
    "成交量 3.6 萬張",
  );
});

test("[FAV-R10.7] writes exactly 10,000 lots as 1.0 萬張 on the two-line rows", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showFavorites(makeStockPrice("2330", "台積電", 1000, 0, 10_000_000));

  expect(screen.getByRole("button", { name: /^台積電 2330/u })).toHaveTextContent(
    "成交量 1.0 萬張",
  );
});

test("[FAV-R8.3] sorts by the clicked header, and reverses on a second click", async () => {
  mockTableLayout();
  await showFavorites(
    makeStockPrice("0050", "元大台灣50", 180),
    makeStockPrice("2330", "台積電", 1000),
    makeStockPrice("2317", "鴻海", 200),
  );

  await userEvent.click(screen.getByRole("button", { name: "價格" }));
  expect(getTableStockNames()).toEqual(["台積電", "鴻海", "元大台灣50"]);
  expect(screen.getByRole("columnheader", { name: /價格/u })).toHaveAttribute(
    "aria-sort",
    "descending",
  );

  await userEvent.click(screen.getByRole("button", { name: "價格" }));
  expect(getTableStockNames()).toEqual(["元大台灣50", "鴻海", "台積電"]);
});

test("hides the sort menu while the table lists the stocks", async () => {
  mockTableLayout();
  await showHoldings(1000);
  await screen.findByRole("table");
  expect(screen.queryByRole("combobox", { name: "排序股票" })).not.toBeInTheDocument();
});

// The favorites of FAV-R5.1: 台積電 moved the most today, then 鴻海, then 台塑.
const FAV_R5_PRICES = [
  makeStockPrice("2330", "台積電", 970, -30),
  makeStockPrice("2317", "鴻海", 204, 4),
  makeStockPrice("1301", "台塑", 40.4, 0.4),
];

test("[FAV-R5.1] keeps the search but not the sort when switching tabs", async () => {
  mockViewport(PHONE_PORTRAIT);
  sidToStockPrice = Object.fromEntries(
    FAV_R5_PRICES.map((price) => [price.sid, price]),
  );
  for (const { sid } of FAV_R5_PRICES) store.dispatch(fakeAddToFavorites(sid));
  await showHoldings(1000);
  await userEvent.type(screen.getByRole("textbox", { name: "搜尋股票" }), "台");
  await userEvent.selectOptions(
    screen.getByRole("combobox", { name: "排序股票" }),
    "名稱",
  );

  await userEvent.click(screen.getByRole("tab", { name: "關注" }));

  expect(screen.getByRole("textbox", { name: "搜尋股票" })).toHaveValue("台");
  expect(screen.getByRole("combobox", { name: "排序股票" })).toHaveDisplayValue(
    "今日漲跌幅",
  );
  await screen.findByText("台塑");
  expect(getListStockNames("關注")).toEqual(["台積電", "台塑"]);
});

// Reloading the page runs the frontend anew, so the page gets a store from fresh modules,
// and the holdings and favorites come back from the backend.
async function reloadMarket(favoriteSids: string[], heldShares: number): Promise<void> {
  cleanup();
  vi.resetModules();
  const { store: newStore } = await import("../../../redux/store");
  const { fakeAddToFavorites: addToFavorites } = await import(
    "../../../redux/slices/MemoSlice"
  );
  const { fetchAllTradeRecords: fetchTradeRecords } = await import(
    "../../../redux/slices/TradeRecordSlice"
  );
  const { default: NewMarket } = await import("./Market");
  for (const sid of favoriteSids) newStore.dispatch(addToFavorites(sid));
  render(
    <Provider store={newStore}>
      <MemoryRouter initialEntries={["/market"]}>
        <NewMarket />
      </MemoryRouter>
    </Provider>,
  );
  await act(async () => {
    newStore.dispatch(fetchTradeRecords.pending("request", "1"));
    newStore.dispatch(
      fetchTradeRecords.fulfilled(makeTradeRecordState(heldShares), "request", "1"),
    );
  });
}

test("[FAV-R5.2] starts over from the holdings and the default sorts after a reload", async () => {
  mockViewport(PHONE_PORTRAIT);
  const favoriteSids = FAV_R5_PRICES.map(({ sid }) => sid);
  sidToStockPrice = Object.fromEntries(
    FAV_R5_PRICES.map((price) => [price.sid, price]),
  );
  for (const sid of favoriteSids) store.dispatch(fakeAddToFavorites(sid));
  await showHoldings(1000);
  await userEvent.selectOptions(
    screen.getByRole("combobox", { name: "排序股票" }),
    "名稱",
  );
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  await userEvent.type(screen.getByRole("textbox", { name: "搜尋股票" }), "積");
  await userEvent.selectOptions(
    screen.getByRole("combobox", { name: "排序股票" }),
    "名稱",
  );

  await reloadMarket(favoriteSids, 1000);

  expect(screen.getByRole("tab", { name: "持股" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(screen.getByRole("textbox", { name: "搜尋股票" })).toHaveValue("");
  expect(screen.getByRole("combobox", { name: "排序股票" })).toHaveDisplayValue(
    "市值高到低",
  );
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));
  expect(screen.getByRole("combobox", { name: "排序股票" })).toHaveDisplayValue(
    "今日漲跌幅",
  );
});

test("[FAV-R5.3] keeps a tab's sort when switching back to it", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showHoldings(1000);
  await userEvent.selectOptions(
    screen.getByRole("combobox", { name: "排序股票" }),
    "名稱",
  );
  await userEvent.click(screen.getByRole("tab", { name: "關注" }));

  await userEvent.click(screen.getByRole("tab", { name: "持股" }));

  expect(screen.getByRole("combobox", { name: "排序股票" })).toHaveDisplayValue("名稱");
});

test("[FAV-R8.5] offers a sort chosen on the table in the menu of the two-line rows", async () => {
  const viewport = mockViewport(DESKTOP);
  layout.hasRoomForTable = true;
  await showHoldings(1000);
  await userEvent.click(await screen.findByRole("button", { name: "庫存" }));

  layout.hasRoomForTable = false;
  act(() => viewport.resize(PHONE_PORTRAIT));

  expect(screen.getByRole("combobox", { name: "排序股票" })).toHaveDisplayValue(
    "庫存多到少",
  );
});

function makeTradePlan(
  planType: TradePlan["plan_type"],
  targetPrice: number,
): TradePlan {
  return {
    id: `${planType}-${targetPrice}`,
    sid: "2330",
    company_name: "台積電",
    plan_type: planType,
    target_price: targetPrice,
    target_quantity: 1000,
  };
}

async function showFavoriteWithPlans(
  close: number,
  ...tradePlans: TradePlan[]
): Promise<HTMLTableCellElement> {
  mockTableLayout();
  // The store ignores a request's result unless it saw the request start.
  store.dispatch(fetchAllTradePlans.pending("plans"));
  store.dispatch(fetchAllTradePlans.fulfilled(tradePlans, "plans"));
  await showFavorites(makeStockPrice("2330", "台積電", close));
  return getTableCell("2330", "股票");
}

test("[PLAN-R14.1] shows the distance to a plan exactly 5% away", async () => {
  const stockCell = await showFavoriteWithPlans(100, makeTradePlan("buy", 95));
  expect(stockCell).toHaveTextContent("距買進價 5.0%");
});

test("[PLAN-R14.2] hides the distance to a plan more than 5% away", async () => {
  const stockCell = await showFavoriteWithPlans(100, makeTradePlan("buy", 94));
  expect(stockCell).not.toHaveTextContent(/距(買進|賣出)價/u);
});

test("[PLAN-R14.3] shows the nearest of several plans", async () => {
  const stockCell = await showFavoriteWithPlans(
    100,
    makeTradePlan("buy", 97),
    makeTradePlan("sell", 102),
  );
  expect(stockCell).toHaveTextContent("距賣出價 2.0%");
});

test("[PLAN-R14.4] hides the distance while the stock has no price", async () => {
  const stockCell = await showFavoriteWithPlans(0, makeTradePlan("buy", 100));
  expect(stockCell).not.toHaveTextContent(/距(買進|賣出)價/u);
});

test("[PLAN-R14.5] shows the distance to a plan in place of the volume on the narrow favorites", async () => {
  mockViewport(PHONE_PORTRAIT);
  store.dispatch(fetchAllTradePlans.pending("plans"));
  store.dispatch(fetchAllTradePlans.fulfilled([makeTradePlan("buy", 97)], "plans"));
  await showFavorites(makeStockPrice("2330", "台積電", 100, 0, 3_500_000));

  const row = screen.getByRole("button", { name: /^台積電 2330/u });
  expect(row).toHaveTextContent("計畫：距買進價 3.0%");
  expect(row).not.toHaveTextContent("成交量");
});

test("[PLAN-R14.6] shows no distance to a plan on the holdings", async () => {
  const viewport = mockViewport(DESKTOP);
  layout.hasRoomForTable = true;
  sidToStockPrice = { "2330": makeStockPrice("2330", "台積電", 100) };
  store.dispatch(fetchAllTradePlans.pending("plans"));
  store.dispatch(fetchAllTradePlans.fulfilled([makeTradePlan("buy", 97)], "plans"));
  await showHoldings(1000);
  await fetchHoldingPrices();

  expect(getTableCell("2330", "股票")).not.toHaveTextContent(/距(買進|賣出)價/u);

  layout.hasRoomForTable = false;
  act(() => viewport.resize(PHONE_PORTRAIT));

  expect(screen.getByRole("button", { name: /^台積電 2330/u })).not.toHaveTextContent(
    /距(買進|賣出)價/u,
  );
});

test("[PLAN-R14.7] shows no distance to a plan of a delisted stock", async () => {
  mockViewport(PHONE_PORTRAIT);
  // 2.5% from the last price, which would be within the 5% of PLAN-R14.1.
  const plan: TradePlan = {
    ...makeTradePlan("buy", 11.5),
    sid: "2888",
    company_name: "新光金",
  };
  store.dispatch(fetchAllTradePlans.pending("plans"));
  store.dispatch(fetchAllTradePlans.fulfilled([plan], "plans"));
  await showFavorites(DELISTED_2888);

  const row = screen.getByRole("button", { name: /^新光金 2888/u });
  expect(row).not.toHaveTextContent(/距(買進|賣出)價/u);
  expect(row).toHaveTextContent("成交量 --");
});

// A screen reader hears the row's label in place of the volume of 「--」 that it shows.
test("says in a narrow favorite's label that it has no trades yet", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showFavorites(makeStockPrice("2330", "台積電", 1000, 0, 0));

  expect(screen.getByRole("button", { name: /^台積電 2330/u })).toHaveAccessibleName(
    /，目前還沒有成交$/u,
  );
});

test("explains a volume of -- for a favorite that has a price", async () => {
  mockTableLayout();
  await showFavorites(makeStockPrice("2330", "台積電", 1000, 0, 0));

  expect(getTableCell("2330", "成交量（張）")).toHaveTextContent(/^--$/u);
  expect(
    screen.getByText("成交量的「--」表示這檔股票目前還沒有成交。"),
  ).toBeInTheDocument();
});

test("[FAV-R10.5] writes a volume of 10,000 lots or more in full", async () => {
  mockTableLayout();
  await showFavorites(makeStockPrice("2330", "台積電", 1000, 0, 36_000_000));
  expect(getTableCell("2330", "成交量（張）")).toHaveTextContent(/^36,000$/u);
});

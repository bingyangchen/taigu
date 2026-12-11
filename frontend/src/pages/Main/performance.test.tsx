import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CallbackDataParams } from "echarts/types/dist/shared";
import type { DataRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import dollarSignStyles from "../../components/DollarSign/DollarSign.module.scss";
import percentSignStyles from "../../components/PercentSign/PercentSign.module.scss";
import { fetchAllCashDividendRecords } from "../../redux/slices/CashDividendRecordSlice";
import { fetchAllDiscounts } from "../../redux/slices/HandlingFeeDiscountSlice";
import { fetchStockInfo } from "../../redux/slices/StockInfoSlice";
import { fetchAllTradeRecords } from "../../redux/slices/TradeRecordSlice";
import { store } from "../../redux/store";
import { renderInApp } from "../../testing/appEnvironment";
import { getChartOption } from "../../testing/chart";
import { type FetchStub, stubFetch } from "../../testing/fetch";
import { DESKTOP, mockViewport } from "../../testing/viewport";
import { computeTradeRecordState, stubWorker } from "../../testing/worker";
import type { CashDividendRecord, TradeRecord } from "../../types";
import Dashboard from "./Dashboard/Dashboard";
import Details from "./Details/Details";

vi.mock("../../storage/localDatabase");
vi.mock("../../components/HistoricalPriceLineChart/HistoricalPriceLineChart", () => ({
  default: () => null,
}));
vi.mock("../../components/StockIntradayLineChart/StockIntradayLineChart", () => ({
  default: () => null,
}));
vi.mock("../../components/InventoryHistogram/InventoryHistogram", () => ({
  default: () => null,
}));

const NAMES: Record<string, string> = {
  "2330": "台積電",
  "2317": "鴻海",
  "0050": "元大台灣50",
};

// Monday 2026-08-03, 12:00 in Taiwan: after 08:00, when the chart shows today (PERF-R3).
const NOW = new Date("2026-08-03T04:00:00Z");

const user = userEvent.setup();
let backend: FetchStub;
let nextId = 1;

beforeAll(() => {
  // jsdom has no Worker; the page's own histogram worker does not matter here.
  stubWorker(() => []);
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  mockViewport(DESKTOP);
  backend = stubFetch();
  backend.on("get", "cash-dividends", { body: { data: [] } });
  backend.on("get", "handling-fee/discount", { body: { data: [] } });
  backend.on("get", "market/current-stock-info", { body: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

/** The date `days` days before today, as the records store it. */
function daysAgo(days: number): string {
  const date = new Date(NOW);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

function trade(
  sid: string,
  date: string,
  shares: number,
  price: number,
  fee = 0,
): TradeRecord {
  return {
    id: nextId++,
    deal_time: date,
    sid,
    company_name: NAMES[sid],
    deal_price: price,
    deal_quantity: shares,
    handling_fee: fee,
  };
}

function dividend(sid: string, date: string, amount: number): CashDividendRecord {
  return {
    id: nextId++,
    deal_time: date,
    sid,
    company_name: NAMES[sid],
    cash_dividend: amount,
  };
}

/**
 * Loads the user's records as the app does on load: the trade records through the
 * trade records worker's own code, the rest from the backend.
 */
async function loadRecords({
  trades,
  dividends = [],
  discounts = [],
  prices = {},
}: {
  trades: TradeRecord[];
  dividends?: CashDividendRecord[];
  discounts?: { date: string; amount: number }[];
  prices?: Record<string, number>;
}): Promise<void> {
  backend.on("get", "cash-dividends", { body: { data: dividends } });
  backend.on("get", "handling-fee/discount", {
    body: {
      data: discounts.map((discount) => ({ id: nextId++, ...discount, memo: "" })),
    },
  });
  backend.on("get", "market/current-stock-info", {
    body: Object.fromEntries(
      Object.entries(prices).map(([sid, close]) => [
        sid,
        {
          sid,
          name: NAMES[sid],
          close,
          fluct_price: 0,
          quantity: 1000,
          date: daysAgo(1),
        },
      ]),
    ),
  });
  const state = await computeTradeRecordState(trades);
  await act(async () => {
    store.dispatch(fetchAllTradeRecords.pending("load", "1"));
    store.dispatch(fetchAllTradeRecords.fulfilled(state, "load", "1"));
    await store.dispatch(fetchAllCashDividendRecords());
    await store.dispatch(fetchAllDiscounts());
    await store.dispatch(fetchStockInfo(Object.keys(prices)));
  });
}

function renderPages(path: string): DataRouter {
  return renderInApp(
    [
      { path: "/", element: <Dashboard /> },
      { path: "/market", element: <p>市場</p> },
      { path: "/market/:sid", element: <Details /> },
    ],
    { initialPath: path },
  );
}

/** The dashboard's 投入金額 block: its amount, chart and ranges. */
const cashInvestedBlock = (): HTMLElement =>
  screen.getByText("投入金額").parentElement?.parentElement as HTMLElement;

/**
 * The figure shown right after `label`, such as a dashboard card's or the details
 * page's summary figure, with the dollar and percent signs that CSS draws as text.
 */
function getFigure(label: string): string {
  const figure = screen.getByText(label).nextElementSibling?.cloneNode(true) as Element;
  for (const sign of figure.querySelectorAll(`.${dollarSignStyles.main}`))
    sign.textContent = "$";
  for (const sign of figure.querySelectorAll(`.${percentSignStyles.main}`))
    sign.textContent = "%";
  return figure.textContent ?? "";
}

/**
 * The cash invested chart's points from left to right, each as the tooltip shows it
 * when the pointer is over that point.
 */
function getChartPoints(): string[] {
  const option = getChartOption(cashInvestedBlock());
  const dates = (option.xAxis as { data: string[] }).data;
  const values = (option.series as { data: number[] }[])[0].data;
  const tooltip = option.tooltip as {
    formatter: (params: Partial<CallbackDataParams>[]) => string;
  };
  return dates.map((date, index) =>
    tooltip.formatter([{ name: date, value: values[index] }]),
  );
}

const point = (date: string, amount: string): string => `${date}<br/>$${amount}`;

test("[PERF-R1.1] adds up the cash invested in each holding", async () => {
  await loadRecords({
    trades: [
      trade("2330", daysAgo(0), 1000, 100, 142),
      trade("2317", daysAgo(0), 500, 110, 78),
    ],
  });
  renderPages("/");

  // The amount counts up to the total.
  await vi.waitFor(() => expect(cashInvestedBlock()).toHaveTextContent("$155,000"));
});

test("[PERF-R2.1] offers a first trade record when there is none", async () => {
  await loadRecords({ trades: [] });
  renderPages("/");

  const block = cashInvestedBlock();
  expect(within(block).getByText("$0")).toBeVisible();
  expect(within(block).queryByTestId("chart")).not.toBeInTheDocument();
  for (const range of ["1M", "1Q", "1Y", "ALL"]) {
    expect(screen.queryByRole("tab", { name: range })).not.toBeInTheDocument();
    expect(screen.queryByText(range)).not.toBeInTheDocument();
  }
  await user.click(within(block).getByText("點這裡"));
  expect(await screen.findByRole("dialog", { name: "新增交易紀錄" })).toBeVisible();
});

test("[PERF-R3.1] draws one point a day, weekends included", async () => {
  await loadRecords({
    trades: [
      trade("2330", daysAgo(10), 1000, 100, 142),
      trade("2330", daysAgo(5), 1000, 110, 156),
    ],
  });
  renderPages("/");
  await user.click(screen.getByText("ALL"));

  expect(getChartPoints()).toEqual([
    ...[10, 9, 8, 7, 6].map((days) => point(daysAgo(days), "100,000")),
    ...[5, 4, 3, 2, 1, 0].map((days) => point(daysAgo(days), "210,000")),
  ]);
  // 2026-07-25 and 07-26, a Saturday and a Sunday, are among the points.
  expect(daysAgo(9)).toBe("2026-07-25");
});

test("[PERF-R4.1] shows the last 30 days when the app opens", async () => {
  await loadRecords({ trades: [trade("2330", daysAgo(100), 1000, 100, 142)] });
  renderPages("/");

  expect(screen.getByRole("tab", { name: "1M" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const points = getChartPoints();
  expect(points[0]).toBe(point(daysAgo(29), "100,000"));
  expect(points.at(-1)).toBe(point(daysAgo(0), "100,000"));
});

test("[PERF-R4.2] shows every point when the records are shorter than the range", async () => {
  await loadRecords({ trades: [trade("2330", daysAgo(100), 1000, 100, 142)] });
  renderPages("/");
  await user.click(screen.getByText("1Y"));

  const points = getChartPoints();
  expect(points[0]).toBe(point(daysAgo(100), "100,000"));
  expect(points.at(-1)).toBe(point(daysAgo(0), "100,000"));
});

test("[PERF-R4.3] keeps the range after another page", async () => {
  await loadRecords({ trades: [trade("2330", daysAgo(100), 1000, 100, 142)] });
  const router = renderPages("/");
  await user.click(screen.getByText("1Y"));

  await act(() => router.navigate("/market"));
  expect(screen.getByText("市場")).toBeInTheDocument();
  await act(() => router.navigate("/"));

  expect(screen.getByRole("tab", { name: "1Y" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test.each([
  {
    id: "PERF-R5.1",
    records: () => ({
      trades: [
        trade("2330", daysAgo(365), 1000, 100),
        trade("2330", daysAgo(0), -1000, 110),
      ],
    }),
    xirr: "+10.00%",
  },
  {
    id: "PERF-R6.1",
    records: () => ({
      trades: [
        trade("2330", daysAgo(365), 1000, 100, 1000),
        trade("2330", daysAgo(0), -1000, 110, 1000),
      ],
      dividends: [dividend("2330", daysAgo(0), 5000)],
    }),
    xirr: "+12.87%",
  },
  {
    id: "PERF-R7.1",
    records: () => ({
      trades: [
        trade("2330", daysAgo(365), 1000, 100),
        trade("2330", daysAgo(0), -1000, 110),
        trade("2317", daysAgo(365), 1000, 50),
        trade("2317", daysAgo(0), -1000, 45),
      ],
      discounts: [{ date: daysAgo(0), amount: 1000 }],
    }),
    xirr: "+4.00%",
  },
  {
    id: "PERF-R9.1",
    records: () => ({
      trades: [
        trade("2330", daysAgo(1), 1000, 100),
        trade("2330", daysAgo(0), -1000, 110),
      ],
    }),
    xirr: "+1000.00%",
  },
  {
    id: "PERF-R10.1",
    records: () => ({
      trades: [
        trade("2330", daysAgo(0), 1000, 100, 142),
        trade("2330", daysAgo(0), 500, 100, 71),
      ],
    }),
    xirr: "0.00%",
  },
])(
  "[PERF-R5.1, PERF-R6.1, PERF-R7.1, PERF-R9.1, PERF-R10.1] shows the dashboard's annualized return ($id)",
  async ({ records, xirr }) => {
    await loadRecords(records());
    renderPages("/");

    expect(getFigure("年化報酬率")).toBe(xirr);
  },
);

test("[PERF-R6.2] counts today's market value of the holdings", async () => {
  await loadRecords({
    trades: [
      trade("2330", daysAgo(365), 500, 1000),
      trade("2330", daysAgo(365), 500, 1000),
    ],
    prices: { "2330": 1080 },
  });
  renderPages("/");

  expect(getFigure("目前市值")).toBe("$1,080,000");
  expect(getFigure("年化報酬率")).toBe("+8.00%");
});

// PERF-R11.1: three 2330 trades with the default fees, a capital gain of 25,000.
const PERF_R11_1 = (): TradeRecord[] => [
  trade("2330", daysAgo(3), 1000, 100, 142),
  trade("2330", daysAgo(2), 1000, 110, 156),
  trade("2330", daysAgo(1), -1500, 120, 796),
];

test("[PERF-R11.1] matches a sale with the earliest buys", async () => {
  await loadRecords({ trades: PERF_R11_1() });
  renderPages("/");

  expect(getFigure("實現損益")).toBe("+$25,000");
});

test("[PERF-R13.1] adds up every stock's realized gain", async () => {
  await loadRecords({
    trades: [
      ...PERF_R11_1(),
      trade("2317", daysAgo(2), 1000, 100, 142),
      trade("2317", daysAgo(1), -1000, 90, 398),
    ],
    dividends: [dividend("0050", daysAgo(0), 3000)],
  });
  renderPages("/");

  expect(getFigure("實現損益")).toBe("+$18,000");
});

/** Opens the stock's details page; the page asks the backend for its charts and memo. */
async function openDetails(sid: string): Promise<DataRouter> {
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
  const router = renderPages(`/market/${sid}`);
  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  return router;
}

test("[PERF-R8.1] counts only the stock's own records", async () => {
  await loadRecords({
    trades: [
      trade("2330", daysAgo(365), 500, 1000),
      trade("2330", daysAgo(365), 500, 1000),
      trade("2317", daysAgo(365), 500, 100),
      trade("2317", daysAgo(365), 500, 100),
    ],
    dividends: [dividend("2330", daysAgo(0), 5000)],
    discounts: [{ date: daysAgo(0), amount: 1000 }],
    prices: { "2330": 1080, "2317": 150 },
  });

  const router = await openDetails("2330");
  await vi.waitFor(() => expect(getFigure("年化報酬率")).toBe("+8.50%"));
  await act(() => router.navigate("/market/2317"));
  await vi.waitFor(() => expect(getFigure("年化報酬率")).toBe("+50.00%"));
});

test("[PERF-R12.1] adds the stock's cash dividends to its capital gain", async () => {
  await loadRecords({
    trades: PERF_R11_1(),
    dividends: [dividend("2330", daysAgo(0), 1000), dividend("2330", daysAgo(0), 2000)],
    prices: { "2330": 120 },
  });

  await openDetails("2330");
  expect(getFigure("實現損益")).toBe("+$28,000");
});

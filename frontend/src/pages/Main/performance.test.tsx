import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EChartsOption } from "echarts";
import type { CallbackDataParams } from "echarts/types/dist/shared";
import type { DataRouter } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import dollarSignStyles from "../../components/DollarSign/DollarSign.module.scss";
import percentSignStyles from "../../components/PercentSign/PercentSign.module.scss";
import { fetchHoldingStockInfo } from "../../redux/slices/StockInfoSlice";
import { store } from "../../redux/store";
import { TEST_ACCOUNT } from "../../testing/account";
import { renderAppWithRecords, waitForMainToLoad } from "../../testing/accountRecords";
import { endRipples } from "../../testing/animation";
import { renderApp } from "../../testing/app";
import { getChartOption } from "../../testing/chart";
import { getByCombinedText } from "../../testing/combinedText";
import type { FetchStub } from "../../testing/fetch";
import { stubAppBackend } from "../../testing/mainStartup";
import {
  chooseStock,
  expandStep,
  field,
  openSidebarMenuItem,
} from "../../testing/recordPages";
import { getCurrentPath } from "../../testing/router";
import { DEVICE_CLOCKS, setTaiwanTime, switchTimeZone } from "../../testing/timeZone";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import type { CashDividendRecord, TradeRecord } from "../../types";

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

// Monday 2026-08-03, 12:00 in Taiwan.
const NOW = new Date("2026-08-03T04:00:00Z");

const user = userEvent.setup();
let nextId = 1;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  mockViewport(DESKTOP);
});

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

/** Answers with these records and prices, from which the app computes what it shows. */
function stubBackend({
  trades,
  dividends = [],
  discounts = [],
  prices = {},
}: {
  trades: TradeRecord[];
  dividends?: CashDividendRecord[];
  discounts?: { date: string; amount: number }[];
  prices?: Record<string, number>;
}): FetchStub {
  const backend = stubAppBackend({
    loggedInAs: TEST_ACCOUNT,
    quotes: Object.fromEntries(
      Object.entries(prices).map(([sid, close]) => [
        sid,
        { sid, name: NAMES[sid], close, fluct_price: 0, quantity: 1000 },
      ]),
    ),
  });
  backend.on("get", "trade-records", {
    body: {
      last_revision: trades.length,
      updates: trades,
      deletes: [],
      is_full_snapshot: true,
    },
  });
  backend.on("get", "cash-dividends", { body: { data: dividends } });
  backend.on("get", "handling-fee/discount", {
    body: {
      data: discounts.map((discount) => ({ id: nextId++, ...discount, memo: "" })),
    },
  });
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
  return backend;
}

/**
 * The figure shown right after `label`, with the dollar and percent signs that CSS
 * draws as text.
 */
function getFigure(label: string, container: HTMLElement = document.body): string {
  const figure = within(container)
    .getByText(label)
    .nextElementSibling?.cloneNode(true) as Element;
  for (const sign of figure.querySelectorAll(`.${dollarSignStyles.main}`)) {
    sign.textContent = "$";
  }
  for (const sign of figure.querySelectorAll(`.${percentSignStyles.main}`)) {
    sign.textContent = "%";
  }
  return figure.textContent ?? "";
}

/** The dashboard's line charts; the only one is the 投入金額 chart. */
const getLineCharts = (): EChartsOption[] =>
  screen
    .queryAllByTestId("chart")
    .map((chart) => getChartOption(chart))
    .filter((option) => (option.series as { type: string }[])[0]?.type === "line");

function getChartPoints(): string[] {
  const [option] = getLineCharts();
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
  stubBackend({
    trades: [
      trade("2330", daysAgo(0), 1000, 100, 142),
      trade("2317", daysAgo(0), 500, 110, 78),
    ],
  });
  renderApp("/");

  // The amount counts up to the total once the records load.
  await waitFor(() => expect(getByCombinedText("投入金額$155,000")).toBeVisible());
});

/** The onboarding card, once the records have loaded. */
const findOnboarding = (): Promise<HTMLElement> =>
  screen.findByRole("region", { name: "記下你的第一筆交易" });

/**
 * Whether the dashboard shows a figure that only trade records give, outside the
 * onboarding card, whose feature list names the same figures.
 */
function expectNoFiguresFromTrades(onboarding: HTMLElement): void {
  for (const label of ["投入金額", "投資組合", "年化報酬率"]) {
    expect(
      screen.queryAllByText(label).filter((element) => !onboarding.contains(element)),
    ).toEqual([]);
  }
}

const queryCard = (name: RegExp): HTMLElement | null =>
  screen.queryByRole("link", { name });

test("[PERF-R2.1] shows the realized gain card beside the onboarding card", async () => {
  stubBackend({ trades: [], dividends: [dividend("0050", daysAgo(0), 3000)] });
  renderApp("/");

  const onboarding = await findOnboarding();
  expect(screen.getByRole("heading", { name: "大盤指數" })).toBeVisible();
  const card = queryCard(/^實現損益/) as HTMLElement;
  await waitFor(() => expect(getFigure("實現損益", card)).toBe("+$3,000"));
  expectNoFiguresFromTrades(onboarding);
  expect(queryCard(/^費用與稅\(-\)/u)).not.toBeInTheDocument();
  expect(getLineCharts()).toEqual([]);

  await user.click(within(onboarding).getByRole("button", { name: "新增交易紀錄" }));
  expect(await screen.findByRole("dialog", { name: "新增交易紀錄" })).toBeVisible();
});

/**
 * Saving the first trade record replaces the onboarding with the dashboard's full
 * layout, and the editor that the onboarding opened must stay to show the result.
 */
test("shows the editor's completion view after the first trade record", async () => {
  renderAppWithRecords("/", { viewport: DESKTOP });
  await waitForMainToLoad();

  const onboarding = await findOnboarding();
  await user.click(within(onboarding).getByRole("button", { name: "新增交易紀錄" }));
  await chooseStock(user, "2330");
  await expandStep(user, "成交");
  await user.type(field("成交股數"), "1");
  await user.type(field("成交單價"), "600");
  await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

  expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "記下你的第一筆交易" })).toBeNull(),
  );
  expect(screen.getByText("已新增買進紀錄")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "完成" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("[PERF-R2.2] shows only the onboarding card for a new account", async () => {
  stubBackend({ trades: [] });
  renderApp("/");

  const onboarding = await findOnboarding();
  expect(screen.getByRole("heading", { name: "大盤指數" })).toBeVisible();
  // No sample figures: a made-up amount would read as the user's own money.
  expect(onboarding.querySelector(`.${dollarSignStyles.main}`)).toBeNull();
  expect(within(onboarding).queryByText(/\d/u)).not.toBeInTheDocument();
  expectNoFiguresFromTrades(onboarding);
  expect(queryCard(/^實現損益/u)).not.toBeInTheDocument();
  expect(queryCard(/^費用與稅\(-\)/u)).not.toBeInTheDocument();
});

test("[PERF-R2.3] opens the search window from the onboarding card", async () => {
  stubBackend({ trades: [] });
  renderApp("/");

  const onboarding = await findOnboarding();
  await user.click(within(onboarding).getByRole("button", { name: "搜尋股票" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("combobox")).toHaveFocus();
  expect(getCurrentPath()).toBe("/");
});

test("[PERF-R2.4] shows the fee card beside the onboarding card", async () => {
  stubBackend({ trades: [], discounts: [{ date: daysAgo(0), amount: 200 }] });
  renderApp("/");

  await findOnboarding();
  expect(queryCard(/^費用與稅\(-\)/u)).toBeVisible();
  expect(queryCard(/^實現損益/u)).not.toBeInTheDocument();
});

test("[PERF-R2.5] opens the search page from the onboarding card on a phone", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubBackend({ trades: [] });
  renderApp("/");

  const onboarding = await findOnboarding();
  await user.click(within(onboarding).getByRole("button", { name: "搜尋股票" }));
  await waitFor(() => expect(getCurrentPath()).toBe("/search"));
  expect(await screen.findByText("搜尋台股")).toBeVisible();
  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each(DEVICE_CLOCKS)(
  "[PERF-R3.1] draws one point a day, weekends included ($timeZone, $time in Taiwan)",
  async ({ timeZone, time }) => {
    switchTimeZone(timeZone);
    setTaiwanTime(`2026-08-03T${time}`);
    stubBackend({
      trades: [
        trade("2330", daysAgo(10), 1000, 100, 142),
        trade("2330", daysAgo(5), 1000, 110, 156),
      ],
    });
    renderApp("/");
    await user.click(await screen.findByRole("tab", { name: "ALL" }));

    await waitFor(() =>
      expect(getChartPoints()).toEqual([
        ...[10, 9, 8, 7, 6].map((days) => point(daysAgo(days), "100,000")),
        ...[5, 4, 3, 2, 1, 0].map((days) => point(daysAgo(days), "210,000")),
      ]),
    );
    // 2026-07-25 and 07-26, a Saturday and a Sunday, are among the points.
    expect(daysAgo(9)).toBe("2026-07-25");
  },
);

test("draws the new day's point when the app stays open past midnight", async () => {
  setTaiwanTime("2026-08-02T23:59");
  stubBackend({
    trades: [trade("2330", "2026-08-01", 1000, 100, 142)],
    prices: { "2330": 100 },
  });
  renderApp("/");
  await waitFor(() =>
    expect(getChartPoints().at(-1)).toBe(point("2026-08-02", "100,000")),
  );

  // The next price update renders the dashboard without changing the chart's own data.
  setTaiwanTime("2026-08-03T00:01");
  await act(() => store.dispatch(fetchHoldingStockInfo()));

  expect(getChartPoints().at(-1)).toBe(point("2026-08-03", "100,000"));
});

test("[PERF-R4.1] shows the last 30 days when the app opens", async () => {
  stubBackend({ trades: [trade("2330", daysAgo(100), 1000, 100, 142)] });
  renderApp("/");

  expect(await screen.findByRole("tab", { name: "1M" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await waitFor(() => {
    const points = getChartPoints();
    expect(points[0]).toBe(point(daysAgo(29), "100,000"));
    expect(points.at(-1)).toBe(point(daysAgo(0), "100,000"));
  });
});

test("[PERF-R4.2] shows every point when the records are shorter than the range", async () => {
  stubBackend({ trades: [trade("2330", daysAgo(100), 1000, 100, 142)] });
  renderApp("/");
  await user.click(await screen.findByRole("tab", { name: "1Y" }));

  await waitFor(() => {
    const points = getChartPoints();
    expect(points[0]).toBe(point(daysAgo(100), "100,000"));
    expect(points.at(-1)).toBe(point(daysAgo(0), "100,000"));
  });
});

test("[PERF-R4.3] keeps the range after another page", async () => {
  stubBackend({ trades: [trade("2330", daysAgo(100), 1000, 100, 142)] });
  renderApp("/");
  await user.click(await screen.findByRole("tab", { name: "1Y" }));

  await user.click(screen.getByRole("link", { name: "市場" }));
  act(() => endRipples());
  await waitFor(() => expect(getCurrentPath()).toBe("/market"));
  await user.click(screen.getByRole("link", { name: /^儀表板/ }));
  act(() => endRipples());
  await waitFor(() => expect(getCurrentPath()).toBe("/"));

  expect(await screen.findByRole("tab", { name: "1Y" })).toHaveAttribute(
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
    id: "PERF-R6.3",
    records: () => ({
      trades: [
        trade("2330", daysAgo(365), 1000, 100),
        trade("2330", daysAgo(0), -1500, 110),
      ],
    }),
    xirr: "+65.00%",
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
    id: "PERF-R5.3",
    records: () => ({
      trades: [
        trade("2330", daysAgo(365), 1000, 100),
        trade("2330", daysAgo(200), -1000, 110),
        trade("2330", daysAgo(10), 1000, 110),
        trade("2330", daysAgo(10), -1000, 109),
      ],
    }),
    xirr: "+21.24%",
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
    id: "PERF-R9.2",
    records: () => ({
      trades: [
        trade("2330", daysAgo(30), 1000, 100),
        trade("2330", daysAgo(20), -1000, 110),
        trade("2330", daysAgo(5), 1000, 100),
        trade("2330", daysAgo(5), -1000, 99),
      ],
    }),
    xirr: "+1000.00%",
  },
  {
    id: "PERF-R10.1",
    records: () => ({
      trades: [
        trade("2330", daysAgo(0), 1000, 100),
        trade("2330", daysAgo(0), 500, 100),
      ],
      prices: { "2330": 110 },
    }),
    xirr: "--",
  },
  {
    id: "PERF-R10.2",
    records: () => ({
      trades: [
        trade("2330", daysAgo(10), 1000, 100),
        trade("2330", daysAgo(10), -1000, 110),
      ],
    }),
    xirr: "--",
  },
  {
    id: "PERF-R10.4",
    records: () => ({
      trades: [
        trade("2330", daysAgo(10), 1000, 100),
        trade("2330", daysAgo(10), -1000, 99),
        trade("2330", daysAgo(5), 1000, 100),
        trade("2330", daysAgo(5), -1000, 99),
      ],
    }),
    xirr: "--",
  },
])(
  "[PERF-R5.1, PERF-R5.3, PERF-R6.1, PERF-R6.3, PERF-R7.1, PERF-R9.1, PERF-R9.2, PERF-R10.1, PERF-R10.2, PERF-R10.4] shows the dashboard's annualized return ($id)",
  async ({ records, xirr }) => {
    stubBackend(records());
    renderApp("/");

    await waitFor(() => expect(getFigure("年化報酬率")).toBe(xirr));
  },
);

test("[PERF-R5.2] computes the annualized return of a single buy", async () => {
  stubBackend({
    trades: [trade("2330", daysAgo(365), 1000, 100)],
    prices: { "2330": 110 },
  });
  const router = renderApp("/");

  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+10.00%"));
  await act(() => router.navigate("/market"));
  await waitFor(() =>
    expect(screen.getByRole("region", { name: "持股" })).toHaveTextContent(
      "年化報酬率 +10.00%",
    ),
  );
});

test("[PERF-R10.5] shows -- on the dashboard while a holding has no price", async () => {
  stubBackend({
    trades: [
      trade("2330", daysAgo(365), 1000, 100),
      trade("2317", daysAgo(365), 1000, 50),
    ],
    prices: { "2330": 110 },
  });
  const router = renderApp("/");

  // The figure starts at "--" too, before the prices load, so the check waits for the
  // market value that 2330's price gives.
  await waitFor(() => expect(getFigure("目前市值")).toBe("$110,000"));
  expect(getFigure("年化報酬率")).toBe("--");
  await act(() => router.navigate("/market/2330"));
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+10.00%"));
});

test("[PERF-R6.2] counts today's market value of the holdings", async () => {
  stubBackend({
    trades: [
      trade("2330", daysAgo(365), 500, 1000),
      trade("2330", daysAgo(365), 500, 1000),
    ],
    prices: { "2330": 1080 },
  });
  renderApp("/");

  await waitFor(() => expect(getFigure("目前市值")).toBe("$1,080,000"));
  expect(getFigure("年化報酬率")).toBe("+8.00%");
});

// PERF-R11.1: three 2330 trades with the default fees, a capital gain of 25,000.
const PERF_R11_1 = (): TradeRecord[] => [
  trade("2330", daysAgo(3), 1000, 100, 142),
  trade("2330", daysAgo(2), 1000, 110, 156),
  trade("2330", daysAgo(1), -1500, 120, 796),
];

test("[PERF-R11.1] matches a sale with the earliest buys", async () => {
  stubBackend({ trades: PERF_R11_1() });
  renderApp("/");

  await waitFor(() => expect(getFigure("實現損益")).toBe("+$25,000"));
});

test("[PERF-R11.2] covers the shares sold beyond the inventory with a later buy", async () => {
  stubBackend({
    trades: [
      trade("2330", daysAgo(3), 1000, 100, 142),
      trade("2330", daysAgo(2), -1500, 130, 1052),
      trade("2330", daysAgo(1), 1000, 120, 171),
    ],
  });
  renderApp("/");

  await waitFor(() => expect(getFigure("實現損益")).toBe("+$35,000"));
});

test("[PERF-R11.3] counts no gain for shares sold beyond every buy", async () => {
  stubBackend({ trades: [trade("2330", daysAgo(1), -500, 130, 288)] });
  renderApp("/");

  await waitFor(() => expect(store.getState().tradeRecord.hasLoaded).toBe(true));
  expect(getFigure("實現損益")).toBe("$0");
});

test("[PERF-R13.1] adds up every stock's realized gain", async () => {
  stubBackend({
    trades: [
      ...PERF_R11_1(),
      trade("2317", daysAgo(2), 1000, 100, 142),
      trade("2317", daysAgo(1), -1000, 90, 398),
    ],
    dividends: [dividend("0050", daysAgo(0), 3000)],
  });
  renderApp("/");

  await waitFor(() => expect(getFigure("實現損益")).toBe("+$18,000"));
});

async function openDetails(sid: string): Promise<DataRouter> {
  const router = renderApp(`/market/${sid}`);
  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  return router;
}

test("[PERF-R8.1] counts only the stock's own records", async () => {
  stubBackend({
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
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+8.50%"));
  await act(() => router.navigate("/market/2317"));
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+50.00%"));
});

test("[PERF-R8.2] computes the annualized return of a stock sold out", async () => {
  stubBackend({
    trades: [
      trade("2330", daysAgo(365), 1000, 100),
      trade("2330", daysAgo(0), -1000, 110),
    ],
  });

  await openDetails("2330");
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+10.00%"));
});

test("[PERF-R8.3] recomputes when the cash dividends load late and on a new one", async () => {
  const backend = stubBackend({
    trades: [trade("2330", daysAgo(365), 1000, 100)],
    prices: { "2330": 100 },
  });
  let loadDividends = (): void => {};
  const dividendsLoaded = new Promise<void>((resolve) => (loadDividends = resolve));
  backend.on("get", "cash-dividends", async () => {
    await dividendsLoaded;
    return { body: { data: [dividend("2330", daysAgo(0), 5000)] } };
  });
  backend.on("get", "market/search", {
    body: { data: [{ sid: "2330", name: NAMES["2330"] }] },
  });
  backend.on("post", "cash-dividends", (request) => ({
    body: { id: nextId++, company_name: NAMES["2330"], ...(request.body as object) },
  }));
  renderApp("/market/2330");

  await waitFor(() => expect(store.getState().tradeRecord.hasLoaded).toBe(true));
  loadDividends();
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+5.00%"));

  const dialog = await openSidebarMenuItem(user, "新增現金股利");
  await chooseStock(user, "2330");
  await user.type(field("入帳金額"), "5000");
  await user.click(within(dialog).getByRole("button", { name: "新增現金股利" }));
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("+10.00%"));
});

test("[PERF-R10.3] shows -- for a stock with only a cash dividend", async () => {
  stubBackend({ trades: [], dividends: [dividend("0050", daysAgo(0), 3000)] });

  await openDetails("0050");
  await waitFor(() => expect(getFigure("年化報酬率")).toBe("--"));
});

test("[PERF-R12.1] adds the stock's cash dividends to its capital gain", async () => {
  stubBackend({
    trades: PERF_R11_1(),
    dividends: [dividend("2330", daysAgo(0), 1000), dividend("2330", daysAgo(0), 2000)],
    prices: { "2330": 120 },
  });

  await openDetails("2330");
  await waitFor(() => expect(getFigure("實現損益")).toBe("+$28,000"));
});

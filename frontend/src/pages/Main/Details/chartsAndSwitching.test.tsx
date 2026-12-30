import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";

import { STANDARD_ACCOUNT, TEST_ACCOUNT } from "../../../testing/account";
import { renderApp } from "../../../testing/app";
import { getChartOption } from "../../../testing/chart";
import { getByCombinedText } from "../../../testing/combinedText";
import { advanceFakeTime } from "../../../testing/fakeTime";
import { type FetchStub, holdAnswer } from "../../../testing/fetch";
import { stubAppBackend } from "../../../testing/mainStartup";
import { getCurrentPath } from "../../../testing/router";
import { getSeriesData, renderSsrChart } from "../../../testing/ssrChart";
import { makeStockInfo } from "../../../testing/stockInfo";
import {
  setTaiwanTime,
  switchTimeZone,
  switchToTimeZoneWestOfUtc,
  TAIWAN_TIMES_OF_DAY,
} from "../../../testing/timeZone";
import { makeTouchInit, type ScreenPoint } from "../../../testing/touch";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../../testing/viewport";
import type { StockInfo, TradeRecord } from "../../../types";
import pageStyles from "./Details.module.scss";
import priceStyles from "./PriceSection.module.scss";

const NAMES: Record<string, string> = {
  "2330": "台積電",
  "2454": "聯發科",
  "2317": "鴻海",
};

const user = userEvent.setup();
let backend: FetchStub;
let nextId = 1;

beforeEach(() => {
  // Wednesday 2026-10-21, 10:30 in Taiwan, during the session, on the trading date of
  // `makeStockInfo`'s quotes.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-21T02:30:00Z") });
  backend = stubAppBackend({
    loggedInAs: TEST_ACCOUNT,
    quotes: Object.fromEntries(
      Object.entries(NAMES).map(([sid, name]) => [sid, makeStockInfo({ sid, name })]),
    ),
  });
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
});

function buy(sid: string, shares: number, price: number): TradeRecord {
  return {
    id: nextId++,
    deal_time: "2026-01-02",
    sid,
    company_name: NAMES[sid] ?? sid,
    deal_price: price,
    deal_quantity: shares,
    handling_fee: 0,
  };
}

function stubTrades(records: TradeRecord[]): void {
  backend.on("get", "trade-records", {
    body: {
      last_revision: records.length,
      updates: records,
      deletes: [],
      is_full_snapshot: true,
    },
  });
}

const priceChart = (): HTMLElement =>
  screen.getByLabelText(/^(今日走勢|.+收盤價走勢)$/u);

async function selectChartMode(name: string): Promise<void> {
  await user.click(await screen.findByRole("tab", { name }));
}

test.each([
  {
    id: "STOCK-R4.1",
    // Saturday 2026-10-24, 12:00 in Taiwan.
    now: "2026-10-24T04:00:00Z",
    quoteDate: "2026-10-23",
  },
  {
    id: "STOCK-R4.2",
    // Wednesday 2026-10-21, 08:30 in Taiwan, before the market opens.
    now: "2026-10-21T00:30:00Z",
    quoteDate: "2026-10-20",
  },
])(
  "[STOCK-R4.1, STOCK-R4.2] plots the latest trading day's intraday prices ($id)",
  async ({ now, quoteDate }) => {
    vi.setSystemTime(new Date(now));
    mockViewport(DESKTOP);
    // 09:00, 11:15 and 13:30 are minutes 0, 135 and 270 of the session.
    backend.on("get", "market/intraday-prices", {
      body: {
        date: quoteDate,
        yesterday_price: 23,
        last_fluct_price: 0.3,
        270: 23.3,
        135: 23.1,
        0: 23.2,
      },
    });
    renderApp("/market/2330");

    expect(await screen.findByRole("tab", { name: "今日" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await waitFor(() =>
      expect(within(priceChart()).getByTestId("chart")).toBeVisible(),
    );
    const option = getChartOption(priceChart());
    const plotted = (option.series as { data?: [number, number | null][] }[])
      .flatMap((series) => series.data ?? [])
      .filter((point) => Array.isArray(point) && point[1] !== null)
      .map(([minute, price]) => [minute, price]);
    expect(new Map(plotted as [number, number][])).toEqual(
      new Map([
        [0, 23.2],
        [135, 23.1],
        [270, 23.3],
      ]),
    );
  },
);

test("[STOCK-R5.1] plots the 1Q closes up to today's price", async () => {
  mockViewport(DESKTOP);
  const closes: { date: string; price: number }[] = [];
  for (let day = new Date("2026-08-03"); day <= new Date("2026-10-20"); ) {
    if (day.getUTCDay() !== 0 && day.getUTCDay() !== 6) {
      closes.push({
        date: day.toISOString().slice(0, 10),
        price: 20 + closes.length / 100,
      });
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  backend.on("get", "market/historical-prices", { body: { data: closes } });
  backend.on("get", "market/current-stock-info", {
    body: {
      "2330": makeStockInfo({
        sid: "2330",
        name: "台積電",
        close: 23.45,
        fluct_price: 0.1,
        date: "2026-10-21",
      }),
    },
  });
  renderApp("/market/2330");
  await selectChartMode("1Q");

  await waitFor(() => {
    const option = getChartOption(priceChart());
    const dates = (option.xAxis as { data: string[] }).data;
    const values = (option.series as { data: number[] }[])[0].data;
    expect([dates[0], values[0]]).toEqual(["2026-08-03", 20]);
    expect([dates.at(-1), values.at(-1)]).toEqual(["2026-10-21", 23.45]);
  });
});

function readPlottedCloses(): [string, number][] {
  const option = getChartOption(priceChart());
  const dates = (option.xAxis as { data: string[] }).data;
  const values = (option.series as { data: number[] }[])[0].data;
  return dates.map((date, index) => [date, values[index]]);
}

function stub2888Quote(quote: () => Partial<StockInfo>): void {
  backend.on("get", "market/current-stock-info", () => ({
    body: {
      "2888": makeStockInfo({
        sid: "2888",
        name: "新光金",
        close: 11.8,
        fluct_price: 0.1,
        ...quote(),
      }),
    },
  }));
}

test("[STOCK-R5.8] ends a delisted stock's chart at its last trading day", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "market/historical-prices", {
    body: {
      data: [
        { date: "2026-10-16", price: 11.6 },
        { date: "2026-10-19", price: 11.7 },
        { date: "2026-10-20", price: 11.8 },
      ],
    },
  });
  stub2888Quote(() => ({ date: "2026-10-20", is_delisted: true }));
  renderApp("/market/2888");
  await selectChartMode("1M");

  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-10-16", 11.6],
      ["2026-10-19", 11.7],
      ["2026-10-20", 11.8],
    ]),
  );
});

// Saturday 2026-10-24 in Taiwan, when 2330 last closed on Friday the 23rd.
async function expectChartToEndOnFriday(time: string): Promise<void> {
  setTaiwanTime(`2026-10-24T${time}`);
  mockViewport(DESKTOP);
  backend.on("get", "market/historical-prices", {
    body: {
      data: [
        { date: "2026-10-22", price: 20.5 },
        { date: "2026-10-23", price: 22 },
      ],
    },
  });
  backend.on("get", "market/current-stock-info", {
    body: {
      "2330": makeStockInfo({
        sid: "2330",
        name: "台積電",
        close: 22,
        fluct_price: 1.5,
        date: "2026-10-23",
      }),
    },
  });
  renderApp("/market/2330");
  await selectChartMode("1M");

  await waitFor(() =>
    expect(readPlottedCloses().slice(-2)).toEqual([
      ["2026-10-22", 20.5],
      ["2026-10-23", 22],
    ]),
  );
  const option = getChartOption(priceChart());
  const formatter = (option.tooltip as { formatter: (params: unknown) => string })
    .formatter;
  const dataIndex = readPlottedCloses().length - 1;
  const lines = formatter([{ name: "2026-10-23", value: 22, dataIndex }])
    .split("<br/>")
    .map((line) => line.replace(/<[^>]*>/g, ""));
  expect(lines.slice(0, 3)).toEqual([
    "2026/10/23",
    "價格 $22.00",
    "較前一日 ▲1.50 (7.32%)",
  ]);
}

test.each(TAIWAN_TIMES_OF_DAY)(
  "[STOCK-R5.11] ends the chart at Taiwan's last trading day west of Taiwan (%s in Taiwan)",
  async (time) => {
    switchToTimeZoneWestOfUtc();
    await expectChartToEndOnFriday(time);
  },
);

test.each(TAIWAN_TIMES_OF_DAY)(
  "[STOCK-R5.3] ends the chart at Taiwan's last trading day in Taiwan (%s in Taiwan)",
  async (time) => {
    switchTimeZone("Asia/Taipei");
    await expectChartToEndOnFriday(time);
  },
);

test("[STOCK-R5.12] drops an earlier day without trades once a new day trades", async () => {
  mockViewport(DESKTOP);
  let quote = { date: "2026-10-21", close: 13, quantity: 0 };
  backend.on("get", "market/historical-prices", {
    body: { data: [{ date: "2026-10-20", price: 13.2 }] },
  });
  backend.on("get", "market/current-stock-info", () => ({
    body: { "6236": makeStockInfo({ sid: "6236", name: "中湛", ...quote }) },
  }));
  const router = renderApp("/market/6236");
  await selectChartMode("1M");
  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-10-20", 13.2],
      ["2026-10-21", 13],
    ]),
  );

  await act(() => router.navigate("/market"));
  vi.setSystemTime(new Date("2026-10-22T02:30:00Z"));
  quote = { date: "2026-10-22", close: 13.5, quantity: 1000 };
  await act(() => router.navigate("/market/6236"));

  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-10-20", 13.2],
      ["2026-10-22", 13.5],
    ]),
  );
});

test("[STOCK-R5.13] draws a day's close, not the price fetched during that day", async () => {
  mockViewport(DESKTOP);
  let closes = [{ date: "2026-10-20", price: 20 }];
  backend.on("get", "market/historical-prices", () => ({ body: { data: closes } }));
  backend.on("get", "market/current-stock-info", {
    body: {
      "2330": makeStockInfo({
        sid: "2330",
        name: "台積電",
        date: "2026-10-21",
        close: 20.2,
      }),
    },
  });
  const router = renderApp("/market/2330");
  await selectChartMode("1M");
  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-10-20", 20],
      ["2026-10-21", 20.2],
    ]),
  );

  await act(() => router.navigate("/market"));
  vi.setSystemTime(new Date("2026-10-22T00:00:00Z"));
  closes = [
    { date: "2026-10-20", price: 20 },
    { date: "2026-10-21", price: 20.5 },
  ];
  backend.on("get", "market/current-stock-info", { status: 502, body: {} });
  await act(() => router.navigate("/market/2330"));

  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-10-20", 20],
      ["2026-10-21", 20.5],
    ]),
  );
});

test("keeps the drawn closes while they are fetched again", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "market/historical-prices", {
    body: { data: [{ date: "2026-10-20", price: 20 }] },
  });
  const router = renderApp("/market/2330");
  await selectChartMode("1M");
  await waitFor(() => expect(readPlottedCloses()).toHaveLength(2));
  const drawnCloses = readPlottedCloses();

  await act(() => router.navigate("/market"));
  const answerCloses = holdAnswer(backend, "get", "market/historical-prices");
  await act(() => router.navigate("/market/2330"));
  expect(readPlottedCloses()).toEqual(drawnCloses);

  await answerCloses({ body: { data: [{ date: "2026-10-20", price: 19 }] } });
  expect(readPlottedCloses()[0]).toEqual(["2026-10-20", 19]);
});

test("does not redraw the closes when a fetched quote is the same", async () => {
  vi.useFakeTimers({
    toFake: ["Date", "setInterval", "clearInterval"],
    now: new Date("2026-10-21T02:30:00Z"),
  });
  mockViewport(DESKTOP);
  backend.on("get", "account/me", { body: STANDARD_ACCOUNT });
  backend.on("get", "market/historical-prices", {
    body: { data: [{ date: "2026-10-20", price: 20 }] },
  });
  renderApp("/market/2330");
  await selectChartMode("1M");
  await waitFor(() => expect(readPlottedCloses()).toHaveLength(2));
  const drawnOption = getChartOption(priceChart());
  const countQuoteRequests = (): number =>
    backend.requestsTo("get", "market/current-stock-info?sids=2330").length;
  const earlierQuoteRequests = countQuoteRequests();

  await advanceFakeTime(30_000);
  expect(countQuoteRequests()).toBe(earlierQuoteRequests + 1);
  // Setting an option closes the tooltip that the user is reading.
  expect(getChartOption(priceChart())).toBe(drawnOption);
});

test("[MKT-R25.6] shows the 1M closes once the open stock is delisted", async () => {
  // Wednesday 2026-10-21, 22:29 in Taiwan.
  vi.useFakeTimers({
    toFake: ["Date", "setInterval", "clearInterval"],
    now: new Date("2026-10-21T14:29:00Z"),
  });
  mockViewport(DESKTOP);
  backend.on("get", "account/me", { body: STANDARD_ACCOUNT });
  backend.on("get", "market/historical-prices", {
    body: {
      data: [
        // Before the last 30 days, so the 1M chart leaves it out.
        { date: "2026-09-21", price: 11.5 },
        { date: "2026-09-22", price: 11.6 },
        { date: "2026-10-20", price: 11.7 },
        { date: "2026-10-21", price: 11.8 },
      ],
    },
  });
  let isDelisted = false;
  stub2888Quote(() => ({ date: "2026-10-21", is_delisted: isDelisted }));
  renderApp("/market/2888");
  const hero = await screen.findByRole("region", { name: "新光金" });
  await waitFor(() => expect(hero).toHaveTextContent("▲0.10 (0.85%)"));
  expect(screen.getByRole("tab", { name: "今日" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  isDelisted = true;
  // A Standard user's price refreshes every 30 seconds (MKT-R12).
  await advanceFakeTime(30_000);

  await waitFor(() => expect(hero).toHaveTextContent("已下市"));
  expect(screen.queryByRole("tab", { name: "今日" })).not.toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "1M" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-09-22", 11.6],
      ["2026-10-20", 11.7],
      ["2026-10-21", 11.8],
    ]),
  );
});

// What ECharts draws in the inventory histogram: each bar's x-axis label and shares,
// and the tooltip it shows.
async function readHistogramBars(): Promise<
  { label: string; shares: number; text: string }[]
> {
  const histogram = await screen.findByRole("region", { name: "庫存分佈" });
  await waitFor(() => expect(within(histogram).getByTestId("chart")).toBeVisible());
  const option = getChartOption(histogram);
  const tooltip = option.tooltip as { formatter: (params: unknown) => string };
  return renderSsrChart(option, { width: 600, height: 300 }, (chart) => {
    const data = getSeriesData(chart);
    return Array.from({ length: data.count() }, (_, index) => {
      const row = data.getRawDataItem(index) as [string, number];
      const [label, shares] = row;
      return { label, shares, text: tooltip.formatter([{ value: row }]) };
    });
  });
}

test("[STOCK-R7.1] groups the holding's shares by their buying price", async () => {
  mockViewport(DESKTOP);
  stubTrades([buy("2330", 1000, 500), buy("2330", 500, 550)]);
  renderApp("/market/2330");

  const bars = (await readHistogramBars()).filter((bar) => bar.shares > 0);
  expect(bars).toHaveLength(2);
  for (const [bar, price, shares] of [
    [bars[0], 500, 1000],
    [bars[1], 550, 500],
  ] as const) {
    expect(bar.shares).toBe(shares);
    const [low, high] = bar.label
      .split("–")
      .map((price) => Number(price.replaceAll(",", "")));
    expect(low).toBeLessThanOrEqual(price);
    expect(high).toBeGreaterThan(price);
    expect(bar.text).toBe(`${bar.label}<br/>數量: ${shares.toLocaleString()}`);
  }
});

test("writes the histogram's prices and shares with thousands separators", async () => {
  mockViewport(DESKTOP);
  stubTrades([buy("2330", 1000, 1000), buy("2330", 2000, 1100)]);
  renderApp("/market/2330");

  const bars = (await readHistogramBars()).filter((bar) => bar.shares > 0);
  expect(bars.map((bar) => bar.label)).toEqual(["1,000–1,010", "1,100–1,110"]);
  expect(bars.map((bar) => bar.text)).toEqual([
    "1,000–1,010<br/>數量: 1,000",
    "1,100–1,110<br/>數量: 2,000",
  ]);
});

test("[STOCK-R7.2] keeps the shares of a stock dividend after a sale", async () => {
  mockViewport(DESKTOP);
  stubTrades([buy("2330", 1000, 500), buy("2330", 100, 0), buy("2330", -1000, 600)]);
  renderApp("/market/2330");

  expect(await readHistogramBars()).toMatchObject([{ label: "0", shares: 100 }]);
});

test("[STOCK-R11.1] shows no business when the company has none", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "stock-memo/company-info", {
    body: {
      "2330": {
        sid: "2330",
        company_name: "台積電",
        business: "",
        note: "",
        material_facts: [],
      },
    },
  });
  renderApp("/market/2330");

  const company = await screen.findByRole("region", { name: "公司與重大消息" });
  await waitFor(() =>
    expect(company).toHaveTextContent(/^公司與重大消息目前沒有公司業務摘要。/u),
  );
});

/**
 * Opens `sid` from the 持股 tab, which lists by market value, high to low: 台積電,
 * 聯發科, 鴻海. The price chart shows 1M, whose closes make it draw a chart.
 */
async function showHolding(sid: string, viewport: Viewport): Promise<void> {
  mockViewport(viewport);
  backend.on("get", "market/historical-prices", {
    body: { data: [{ date: "2026-01-02", price: 100 }] },
  });
  const shares: Record<string, number> = { "2330": 3000, "2454": 2000, "2317": 1000 };
  stubTrades(Object.entries(shares).map(([held, count]) => buy(held, count, 100)));
  renderApp(`/market/holding/${sid}`);
  await screen.findByRole("heading", { level: 1, name: NAMES[sid] });
  // The holdings and their prices, which order the list, have loaded.
  await waitFor(() =>
    expect(
      getByCombinedText(`市值${(shares[sid] * 100).toLocaleString()}`),
    ).toBeVisible(),
  );
  await selectChartMode("1M");
  await within(priceChart()).findByTestId("chart");
}

/**
 * After the finger lifts, lets the navigation a swipe starts finish, so a test can
 * tell that none started.
 */
async function swipe(
  element: Element,
  from: ScreenPoint,
  to: ScreenPoint,
): Promise<void> {
  dragTo(element, from, to);
  fireEvent.touchEnd(element, makeTouchInit(to));
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

function dragTo(element: Element, from: ScreenPoint, to: ScreenPoint): void {
  fireEvent.touchStart(element, makeTouchInit(from));
  // A browser reports the finger along the way; the first move sets the direction.
  fireEvent.touchMove(element, makeTouchInit([from[0] - 15, from[1]]));
  fireEvent.touchMove(element, makeTouchInit(to));
}

const swipeLeftOutsideCharts = (): Promise<void> =>
  swipe(screen.getByRole("heading", { level: 1 }), [300, 200], [200, 200]);

// iPad mini: wide, but with touch.
const TABLET_TOUCH: Viewport = { width: 768, height: 1024, canHover: false };

test("[STOCK-R16.1] swipes left to the next stock", async () => {
  await showHolding("2330", PHONE_PORTRAIT);

  await swipeLeftOutsideCharts();

  // The swipe's navigation has finished, which the tests below that expect none rely on.
  expect(getCurrentPath()).toBe("/market/holding/2454");
  expect(
    await screen.findByRole("heading", { level: 1, name: "聯發科" }),
  ).toBeVisible();
});

test("[STOCK-R16.2] stays on the last stock", async () => {
  await showHolding("2317", PHONE_PORTRAIT);

  await swipeLeftOutsideCharts();

  expect(getCurrentPath()).toBe("/market/holding/2317");
  expect(screen.getByRole("heading", { level: 1, name: "鴻海" })).toBeVisible();
});

test("points only where lifting the finger switches to", async () => {
  await showHolding("2317", PHONE_PORTRAIT);
  const heading = screen.getByRole("heading", { level: 1 });
  const getPointedSides = (): string[] =>
    ["left", "right"].filter(
      (side) =>
        document.querySelector(`.${pageStyles[side]}.${pageStyles.active}`) !== null,
    );

  dragTo(heading, [300, 200], [200, 200]);
  expect(getPointedSides()).toEqual([]);

  dragTo(heading, [200, 200], [300, 200]);
  expect(getPointedSides()).toEqual(["left"]);
});

test("[STOCK-R16.4] swipes and uses 上一檔 on a wide touch screen", async () => {
  await showHolding("2330", TABLET_TOUCH);

  await swipeLeftOutsideCharts();
  expect(getCurrentPath()).toBe("/market/holding/2454");
  expect(
    await screen.findByRole("heading", { level: 1, name: "聯發科" }),
  ).toBeVisible();

  await user.click(
    within(screen.getByRole("banner")).getByRole("button", { name: "上一檔" }),
  );
  await waitFor(() => expect(getCurrentPath()).toBe("/market/holding/2330"));
  expect(
    await screen.findByRole("heading", { level: 1, name: "台積電" }),
  ).toBeVisible();
});

test("[STOCK-R16.6] does not switch on a swipe over the price chart", async () => {
  await showHolding("2330", PHONE_PORTRAIT);
  const chart = within(priceChart()).getByTestId("chart");

  await swipe(chart, [300, 200], [150, 200]);

  expect(getCurrentPath()).toBe("/market/holding/2330");
  expect(screen.getByRole("heading", { level: 1, name: "台積電" })).toBeVisible();
});

test("[STOCK-R16.7] does not switch on a swipe over the inventory histogram", async () => {
  await showHolding("2330", PHONE_PORTRAIT);
  const histogram = await screen.findByRole("region", { name: "庫存分佈" });
  const chart = await within(histogram).findByTestId("chart");

  await swipe(chart, [300, 600], [150, 600]);

  expect(getCurrentPath()).toBe("/market/holding/2330");
  expect(screen.getByRole("heading", { level: 1, name: "台積電" })).toBeVisible();
});

// React passes a touch in a dialog on to the component that opened it, wherever the
// dialog is in the DOM.
test("does not switch on a swipe in the note editor", async () => {
  await showHolding("2330", PHONE_PORTRAIT);
  await user.click(await screen.findByRole("button", { name: "寫筆記" }));
  const field = within(await screen.findByRole("dialog")).getByRole("textbox");

  await swipe(field, [300, 600], [150, 600]);

  expect(getCurrentPath()).toBe("/market/holding/2330");
  expect(field).toBeVisible();
});

async function findChartFailure(): Promise<HTMLElement> {
  await within(await screen.findByLabelText(/^(今日走勢|.+收盤價走勢)$/u)).findByText(
    "無法取得走勢",
  );
  return priceChart();
}

const QUOTE_OF_2330 = {
  "2330": makeStockInfo({
    sid: "2330",
    name: "台積電",
    close: 23.45,
    fluct_price: 0.1,
    date: "2026-10-21",
  }),
};

test("[STOCK-R19.1] says the intraday prices could not be fetched", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "market/intraday-prices", "network-error");
  renderApp("/market/2330");

  const chart = await findChartFailure();
  expect(within(chart).getByRole("button", { name: "重試" })).toBeVisible();
  expect(within(chart).queryByTestId("chart")).not.toBeInTheDocument();
  expect(within(chart).queryByText("盤中尚未有成交資料")).not.toBeInTheDocument();
});

test("[STOCK-R19.2] says the closes could not be fetched", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "market/current-stock-info", { body: QUOTE_OF_2330 });
  backend.on("get", "market/historical-prices", "network-error");
  renderApp("/market/2330");
  await selectChartMode("1M");

  const chart = await findChartFailure();
  expect(within(chart).getByRole("button", { name: "重試" })).toBeVisible();
  // Today's price alone would draw a point.
  expect(within(chart).queryByTestId("chart")).not.toBeInTheDocument();
  expect(within(chart).queryByText("目前沒有歷史價格資料")).not.toBeInTheDocument();
  expect(document.querySelector(`.${priceStyles.chart_caption}`)).toBeEmptyDOMElement();
});

test("[MKT-R12.7] fetches the intraday prices again on 重試", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "market/intraday-prices", "network-error");
  renderApp("/market/2330");
  const chart = await findChartFailure();

  backend.on("get", "market/intraday-prices", {
    body: { date: "2026-10-21", yesterday_price: 23, last_fluct_price: 0.1, 5: 23.1 },
  });
  await user.click(within(chart).getByRole("button", { name: "重試" }));

  await waitFor(() => expect(within(priceChart()).getByTestId("chart")).toBeVisible());
  expect(backend.requestsTo("get", "market/intraday-prices")).toHaveLength(2);
  expect(
    within(priceChart()).queryByRole("button", { name: "重試" }),
  ).not.toBeInTheDocument();
});

test("[MKT-R12.8] fetches the closes again on 重試", async () => {
  mockViewport(DESKTOP);
  backend.on("get", "market/current-stock-info", { body: QUOTE_OF_2330 });
  backend.on("get", "market/historical-prices", "network-error");
  renderApp("/market/2330");
  await selectChartMode("1M");
  const chart = await findChartFailure();

  backend.on("get", "market/historical-prices", {
    body: { data: [{ date: "2026-10-20", price: 23.35 }] },
  });
  await user.click(within(chart).getByRole("button", { name: "重試" }));

  await waitFor(() =>
    expect(readPlottedCloses()).toEqual([
      ["2026-10-20", 23.35],
      ["2026-10-21", 23.45],
    ]),
  );
  expect(backend.requestsTo("get", "market/historical-prices")).toHaveLength(2);
  expect(
    within(priceChart()).queryByRole("button", { name: "重試" }),
  ).not.toBeInTheDocument();
});

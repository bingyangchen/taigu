import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DataRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  changeMarketPageSubpage,
  changeStockDetailChartMode,
} from "../../../redux/slices/MainPageSlice";
import { fetchStockInfo } from "../../../redux/slices/StockInfoSlice";
import { fetchAllTradeRecords } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { renderInApp } from "../../../testing/appEnvironment";
import { getChartOption } from "../../../testing/chart";
import { type FetchStub, stubFetch } from "../../../testing/fetch";
import { stubInventoryHistogramWorker } from "../../../testing/inventoryHistogramWorker";
import { renderSsrChart } from "../../../testing/ssrChart";
import { makeTouchInit, type ScreenPoint } from "../../../testing/touch";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../../testing/viewport";
import { computeTradeRecordState } from "../../../testing/worker";
import type { TradeRecord } from "../../../types";
import Details from "./Details";

const NAMES: Record<string, string> = {
  "2330": "台積電",
  "2454": "聯發科",
  "2317": "鴻海",
};

let backend: FetchStub;
let nextId = 1;

beforeEach(async () => {
  await stubInventoryHistogramWorker();
  backend = stubFetch();
  backend.on("get", "market/current-stock-info", ({ query }) => ({
    body: Object.fromEntries(
      (query.get("sids") ?? "")
        .split(",")
        .map((sid) => [
          sid,
          { sid, name: NAMES[sid] ?? sid, close: 100, fluct_price: 0, quantity: 1000 },
        ]),
    ),
  }));
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
});

afterEach(() => {
  vi.useRealTimers();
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

/** Puts the user's trade records in the store, as the trade records worker computes them. */
async function loadTradeRecords(records: TradeRecord[]): Promise<void> {
  const state = await computeTradeRecordState(records);
  store.dispatch(fetchAllTradeRecords.pending("load", "1"));
  store.dispatch(fetchAllTradeRecords.fulfilled(state, "load", "1"));
}

function renderDetails(path: string): DataRouter {
  return renderInApp(
    [
      { path: "/market", element: <p>市場頁</p> },
      { path: "/market/:sid", element: <Details /> },
      { path: "/market/holding/:sid", element: <Details /> },
    ],
    { initialPath: path },
  );
}

const priceChart = (): HTMLElement =>
  screen.getByLabelText(/^(今日走勢|.+收盤價走勢)$/u);

// STOCK-R4: today is not the day of the latest intraday prices.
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
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
    mockViewport(DESKTOP);
    // 09:05, 11:15 and 13:30 are minutes 5, 135 and 270 of the session.
    backend.on("get", "market/intraday-prices", {
      body: {
        date: quoteDate,
        yesterday_price: 23,
        last_fluct_price: 0.3,
        270: 23.3,
        135: 23.1,
        5: 23.2,
      },
    });
    store.dispatch(changeStockDetailChartMode("intraday"));
    renderDetails("/market/2330");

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
        [5, 23.2],
        [135, 23.1],
        [270, 23.3],
      ]),
    );
  },
);

test("[STOCK-R5.1] plots the 1Q closes up to today's price", async () => {
  // Wednesday 2026-10-21, 10:30 in Taiwan, during the session.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-21T02:30:00Z") });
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
      "2330": {
        sid: "2330",
        name: "台積電",
        close: 23.45,
        fluct_price: 0.1,
        quantity: 1000,
        date: "2026-10-21",
      },
    },
  });
  store.dispatch(changeStockDetailChartMode("1Q"));
  renderDetails("/market/2330");

  await waitFor(() => expect(within(priceChart()).getByTestId("chart")).toBeVisible());
  await waitFor(() => {
    const option = getChartOption(priceChart());
    const dates = (option.xAxis as { data: string[] }).data;
    const values = (option.series as { data: number[] }[])[0].data;
    expect([dates[0], values[0]]).toEqual(["2026-08-03", 20]);
    expect([dates.at(-1), values.at(-1)]).toEqual(["2026-10-21", 23.45]);
  });
});

test("[STOCK-R7.1] groups the holding's shares by their buying price", async () => {
  mockViewport(DESKTOP);
  await loadTradeRecords([buy("2330", 1000, 500), buy("2330", 500, 550)]);
  renderDetails("/market/2330");

  const histogram = await screen.findByRole("region", { name: "庫存分佈" });
  await waitFor(() => expect(within(histogram).getByTestId("chart")).toBeVisible());
  const option = getChartOption(histogram);
  // What ECharts draws, binned by the histogram transform, as the tooltip shows each bar.
  const tooltip = option.tooltip as { formatter: (params: unknown) => string };
  const bars = renderSsrChart(option, { width: 600, height: 300 }, (chart) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (chart as any).getModel().getSeriesByIndex(0).getData();
    return Array.from({ length: data.count() }, (_, index) => {
      const [, shares, low, high] = data.getRawDataItem(index) as number[];
      return {
        shares,
        low,
        high,
        text: tooltip.formatter([{ value: data.getRawDataItem(index) }]),
      };
    }).filter((bar) => bar.shares > 0);
  });

  expect(bars).toHaveLength(2);
  expect(bars[0].shares).toBe(1000);
  expect(bars[0].low).toBeLessThanOrEqual(500);
  expect(bars[0].high).toBeGreaterThan(500);
  expect(bars[0].text).toMatch(/<br\/>數量: 1000$/);
  expect(bars[1].shares).toBe(500);
  expect(bars[1].low).toBeLessThanOrEqual(550);
  expect(bars[1].high).toBeGreaterThanOrEqual(550);
  expect(bars[1].text).toMatch(/<br\/>數量: 500$/);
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
  renderDetails("/market/2330");

  const company = await screen.findByRole("region", { name: "公司與重大消息" });
  await waitFor(() =>
    expect(company).toHaveTextContent(/^公司與重大消息目前沒有公司業務摘要。/u),
  );
});

/**
 * Opens 台積電 from the 持股 tab, which lists by market value, high to low: 台積電,
 * 聯發科, 鴻海.
 */
async function showHolding(sid: string, viewport: Viewport): Promise<DataRouter> {
  mockViewport(viewport);
  store.dispatch(changeMarketPageSubpage("holding"));
  store.dispatch(changeStockDetailChartMode("1M"));
  backend.on("get", "market/historical-prices", {
    body: { data: [{ date: "2026-01-02", price: 100 }] },
  });
  await loadTradeRecords([
    buy("2330", 3000, 100),
    buy("2454", 2000, 100),
    buy("2317", 1000, 100),
  ]);
  await act(() => store.dispatch(fetchStockInfo(["2330", "2454", "2317"])));
  const router = renderDetails(`/market/holding/${sid}`);
  await screen.findByRole("heading", { level: 1, name: NAMES[sid] });
  return router;
}

/** A finger that touches `element` at `from`, drags to `to` and lifts. */
function swipe(element: Element, from: ScreenPoint, to: ScreenPoint): void {
  fireEvent.touchStart(element, makeTouchInit(from));
  // A browser reports the finger along the way; the first move sets the direction.
  fireEvent.touchMove(element, makeTouchInit([from[0] - 15, from[1]]));
  fireEvent.touchMove(element, makeTouchInit(to));
  fireEvent.touchEnd(element, makeTouchInit(to));
}

/** Swipes 100px left on the stock's name, outside both charts. */
const swipeLeftOutsideCharts = (): void =>
  swipe(screen.getByRole("heading", { level: 1 }), [300, 200], [200, 200]);

const PHONE_TOUCH: Viewport = { ...PHONE_PORTRAIT, canHover: false };
// iPad mini: wide, but with touch.
const TABLET_TOUCH: Viewport = { width: 768, height: 1024, canHover: false };

test("[STOCK-R16.1] swipes left to the next stock", async () => {
  const router = await showHolding("2330", PHONE_TOUCH);

  swipeLeftOutsideCharts();

  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/market/holding/2454"),
  );
  expect(
    await screen.findByRole("heading", { level: 1, name: "聯發科" }),
  ).toBeVisible();
});

test("[STOCK-R16.2] stays on the last stock", async () => {
  const router = await showHolding("2317", PHONE_TOUCH);

  swipeLeftOutsideCharts();

  expect(router.state.location.pathname).toBe("/market/holding/2317");
  expect(screen.getByRole("heading", { level: 1, name: "鴻海" })).toBeVisible();
});

test("[STOCK-R16.4] swipes and uses 上一檔 on a wide touch screen", async () => {
  const router = await showHolding("2330", TABLET_TOUCH);

  swipeLeftOutsideCharts();
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/market/holding/2454"),
  );
  expect(
    await screen.findByRole("heading", { level: 1, name: "聯發科" }),
  ).toBeVisible();

  await userEvent.click(
    within(screen.getByRole("banner")).getByRole("button", { name: "上一檔" }),
  );
  await waitFor(() =>
    expect(router.state.location.pathname).toBe("/market/holding/2330"),
  );
  expect(
    await screen.findByRole("heading", { level: 1, name: "台積電" }),
  ).toBeVisible();
});

test("[STOCK-R16.6] does not switch on a swipe over the price chart", async () => {
  const router = await showHolding("2330", PHONE_TOUCH);
  const chart = await within(priceChart()).findByTestId("chart");

  swipe(chart, [300, 200], [150, 200]);

  expect(router.state.location.pathname).toBe("/market/holding/2330");
  expect(screen.getByRole("heading", { level: 1, name: "台積電" })).toBeVisible();
});

test("[STOCK-R16.7] does not switch on a swipe over the inventory histogram", async () => {
  const router = await showHolding("2330", PHONE_TOUCH);
  const histogram = await screen.findByRole("region", { name: "庫存分佈" });
  const chart = await within(histogram).findByTestId("chart");

  swipe(chart, [300, 600], [150, 600]);

  expect(router.state.location.pathname).toBe("/market/holding/2330");
  expect(screen.getByRole("heading", { level: 1, name: "台積電" })).toBeVisible();
});

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { EChartsOption, LineSeriesOption } from "echarts";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import summaryStyles from "../../../components/MarketIndexSummary/MarketIndexSummary.module.scss";
import skeletonStyles from "../../../components/Skeleton/Skeleton.module.scss";
import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { getChartOption } from "../../../testing/chart";
import { type FetchStub, stubFetch } from "../../../testing/fetch";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { DESKTOP, mockViewport } from "../../../testing/viewport";
import { computeTradeRecordState, stubWorker } from "../../../testing/worker";
import type { MarketIndex } from "../../../types";

const user = userEvent.setup();
let backend: FetchStub;

const TODAY = "2026-11-24";
const YESTERDAY = "2026-11-23";
const QUOTES: MarketIndex = {
  date: TODAY,
  dates: { tse: TODAY, otc: TODAY },
  tse: { 0: 23010, 90: 23100.5, yesterday_price: 23000, last_fluct_price: 100.5 },
  otc: { 0: 249, 90: 252.5, yesterday_price: 250, last_fluct_price: 2.5 },
};

beforeAll(async () => {
  // jsdom has no Worker. The user has no trade records, so the trade records worker
  // would post the state of none.
  const noRecords = await computeTradeRecordState([]);
  stubWorker(() => noRecords);
});

beforeEach(() => {
  // 10:31 on a Tuesday, during the session.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T10:31:00+08:00`) });
  mockViewport(DESKTOP);
  backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "market/market-index", { body: QUOTES });
  backend.on("get", "market/market-index-historical-prices", {
    body: { last_revision: 0, data: [] },
  });
  backend.on("get", "trade-records", {
    body: { last_revision: 0, updates: [], deletes: [], is_full_snapshot: true },
  });
  for (const endpoint of [
    "cash-dividends",
    "favorites",
    "trade-plans",
    "handling-fee/discount",
  ]) {
    backend.on("get", endpoint, { body: { data: [] } });
  }
  backend.on("get", "market/current-stock-info", { body: {} });
});

afterEach(() => {
  vi.useRealTimers();
});

const marketRegion = (name: "加權指數" | "櫃買指數"): HTMLElement =>
  screen.getByRole("region", { name });

/** The points of a chart, each as its tooltip's lines without markup. */
function getChartPoints(option: EChartsOption): string[][] {
  const series = option.series as LineSeriesOption[];
  const tooltipSeries = series.find((item) => item.id === "tooltip");
  const tooltip = option.tooltip as { formatter: (params: unknown) => string };
  return (tooltipSeries?.data ?? []).map((point) => {
    const value = (point as { value: [number, number] }).value;
    return tooltip
      .formatter([{ seriesId: "tooltip", value }])
      .split("<br/>")
      .map((line) => line.replace(/<[^>]*>/g, ""));
  });
}

async function openFromDashboard(): Promise<void> {
  await user.click(await screen.findByRole("link", { name: /大盤指數/ }));
  act(() => endRipples());
  await waitFor(() => expect(getCurrentPath()).toBe("/market-index"));
}

test("[MKT-R13.3] shows loading slots in the card and the rest of the dashboard meanwhile", async () => {
  backend.on("get", "market/market-index", () => new Promise(() => {}));
  renderApp("/");

  const card = await screen.findByRole("link", { name: /大盤指數/ });
  for (const name of ["加權指數", "櫃買指數"]) {
    const market = within(card).getByText(name).closest(`.${summaryStyles.market}`);
    const chart = market?.querySelector(`.${summaryStyles.chart}`);
    const values = market?.querySelector(`.${summaryStyles.values}`);
    expect(chart?.querySelectorAll(`.${skeletonStyles.skeleton}`)).toHaveLength(1);
    expect(values?.querySelectorAll(`.${skeletonStyles.skeleton}`)).toHaveLength(2);
    expect(within(market as HTMLElement).queryByText(/\d/)).not.toBeInTheDocument();
  }
  expect(screen.getByText("投入金額")).toBeVisible();
  expect(screen.getByText("年化報酬率")).toBeVisible();
  expect(backend.requestsTo("get", "market/market-index")).toHaveLength(1);
});

test("[MKT-R13.7] shows the quotes the service worker answers from its cache", async () => {
  backend.on("get", "market/market-index", {
    body: QUOTES,
    headers: { "X-Taigu-Cache-Fallback": "1" },
  });
  renderApp("/");

  const card = await screen.findByRole("link", { name: /大盤指數/ });
  await within(card).findByText("23,100.5");
  expect(within(card).getByText("▲100.5 (0.44%)")).toBeVisible();
  expect(within(card).getByText("252.5")).toBeVisible();
  expect(within(card).getByText("▲2.5 (1.00%)")).toBeVisible();
  expect(within(card).getAllByTestId("chart")).toHaveLength(2);
  expect(screen.queryByText(/失敗/)).not.toBeInTheDocument();
});

test.each(["回儀表板", "the browser's Back"])(
  "[MKT-R14.1] opens both summaries and today's charts from the card, then returns by %s",
  async (way) => {
    renderApp("/");
    await openFromDashboard();

    expect(screen.getByRole("tab", { name: "今日" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("行情日期 2026/11/24")).toBeVisible();
    const tse = within(marketRegion("加權指數"));
    expect(tse.getByText("23,100.5")).toBeVisible();
    expect(tse.getByText("▲100.5 (0.44%)")).toBeVisible();
    const otc = within(marketRegion("櫃買指數"));
    expect(otc.getByText("252.5")).toBeVisible();
    expect(otc.getByText("▲2.5 (1.00%)")).toBeVisible();
    const tseChart = tse.getByRole("img", { name: "加權指數今日走勢（點）" });
    expect(getChartPoints(getChartOption(tseChart)).map((lines) => lines[0])).toEqual([
      "09:00",
      "10:30",
    ]);
    expect(otc.getByRole("img", { name: "櫃買指數今日走勢（點）" })).toBeVisible();

    if (way === "回儀表板") {
      await user.click(screen.getByRole("button", { name: "回儀表板" }));
    } else {
      await pressBack();
    }
    await waitFor(() => expect(getCurrentPath()).toBe("/"));
    expect(await screen.findByRole("link", { name: /大盤指數/ })).toBeVisible();
  },
);

test("[MKT-R14.2] loads the quotes itself on a direct visit and returns to the dashboard", async () => {
  renderApp("/market-index");

  const tseChart = await within(
    await screen.findByRole("region", { name: "加權指數" }),
  ).findByRole("img", { name: "加權指數今日走勢（點）" });
  expect(getChartPoints(getChartOption(tseChart))).toHaveLength(2);
  const otcChart = within(marketRegion("櫃買指數")).getByRole("img", {
    name: "櫃買指數今日走勢（點）",
  });
  expect(getChartPoints(getChartOption(otcChart))).toHaveLength(2);
  expect(backend.requestsTo("get", "market/market-index")).toHaveLength(1);

  await user.click(screen.getByRole("button", { name: "回儀表板" }));
  await waitFor(() => expect(getCurrentPath()).toBe("/"));
  expect(await screen.findByText("投入金額")).toBeVisible();
});

test("[MKT-R14.9] labels each index with its own date and plots the OTC quote on it", async () => {
  backend.on("get", "market/market-index", {
    body: { ...QUOTES, dates: { tse: TODAY, otc: YESTERDAY } },
  });
  backend.on("get", "market/market-index-historical-prices", ({ query }) => ({
    body: {
      last_revision: 1,
      data:
        query.get("market") === "otc"
          ? [{ date: "2026-11-20", price: 249 }]
          : [{ date: YESTERDAY, price: 23000 }],
    },
  }));
  renderApp("/");

  const card = await screen.findByRole("link", { name: /大盤指數/ });
  await within(card).findByText("23,100.5");
  const identityOf = (name: string): HTMLElement =>
    within(card).getByText(name).parentElement as HTMLElement;
  expect(identityOf("加權指數")).toHaveTextContent("行情日期 2026/11/24");
  expect(identityOf("櫃買指數")).toHaveTextContent("行情日期 2026/11/23");

  await openFromDashboard();
  await user.click(screen.getByRole("tab", { name: /^1M/ }));
  expect(
    within(marketRegion("加權指數")).getByText("行情日期 2026/11/24"),
  ).toBeVisible();
  expect(
    within(marketRegion("櫃買指數")).getByText("行情日期 2026/11/23"),
  ).toBeVisible();
  const otcChart = await within(marketRegion("櫃買指數")).findByRole("img", {
    name: "櫃買指數歷史走勢（點）",
  });
  const option = getChartOption(otcChart);
  const dates = (option.xAxis as { data: string[] }).data;
  const values = (option.series as LineSeriesOption[])[0].data as number[];
  expect(dates.at(-1)).toBe(YESTERDAY);
  expect(values.at(-1)).toBe(252.5);
});

test.each(["/market-index/tse", "/market-index/otc"])(
  "[MKT-R14.13] shows the not-found page at %s",
  async (path) => {
    renderApp(path);
    expect(
      await screen.findByRole("heading", { level: 1, name: "找不到頁面" }),
    ).toBeVisible();
    expect(screen.getByText("404")).toBeVisible();
    expect(getCurrentPath()).toBe(path);
  },
);

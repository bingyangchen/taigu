/** @vitest-environment node */

import type { EChartsOption } from "echarts";
import * as echarts from "echarts";
import { describe, expect, test } from "vitest";

import { SPACE } from "../styles/tokens";
import { makeHistoricalPriceChartOption } from "./HistoricalPriceLineChart/HistoricalPriceLineChart";
import { makeMarketIndexHistoricalChartOption } from "./MarketIndexHistoricalLineChart/MarketIndexHistoricalLineChart";
import { makeMarketIndexIntradayChartOption } from "./MarketIndexIntradayLineChart/MarketIndexIntradayLineChart";
import { makeStockIntradayChartOption } from "./StockIntradayLineChart/StockIntradayLineChart";

const PHONE_CHART_WIDTH = 390;

const DATES = Array.from({ length: 30 }, (_, index) =>
  new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10),
);
const VALUES = DATES.map((_, index) => 22850 + index * 5);
const PREVIOUS_VALUES = [null, ...VALUES.slice(0, -1)];

function buildIntradayData(): [number, number | null][] {
  return Array.from({ length: 271 }, (_, minute) => [minute, 100 + (minute % 7)]);
}

const CHARTS: {
  name: string;
  firstPoint: string | number;
  makeOption: (isNarrowLayout: boolean) => EChartsOption | null;
}[] = [
  {
    name: "market index intraday",
    firstPoint: 0,
    makeOption: (isNarrowLayout) =>
      makeMarketIndexIntradayChartOption(buildIntradayData(), 102, isNarrowLayout),
  },
  {
    name: "market index historical",
    firstPoint: DATES[0],
    makeOption: (isNarrowLayout) =>
      makeMarketIndexHistoricalChartOption(
        DATES,
        VALUES,
        PREVIOUS_VALUES,
        isNarrowLayout,
      ),
  },
  {
    name: "stock intraday",
    firstPoint: 0,
    makeOption: (isNarrowLayout) =>
      makeStockIntradayChartOption(buildIntradayData(), 102, isNarrowLayout),
  },
  {
    name: "stock historical",
    firstPoint: DATES[0],
    makeOption: (isNarrowLayout) =>
      makeHistoricalPriceChartOption(
        {
          dates: DATES,
          values: VALUES,
          previousValues: PREVIOUS_VALUES,
          isWaiting: false,
        },
        { dates: [], values: [] },
        isNarrowLayout,
      ),
  },
];

function render<T>(option: EChartsOption, read: (chart: echarts.ECharts) => T): T {
  const chart = echarts.init(null, null, {
    renderer: "svg",
    ssr: true,
    width: PHONE_CHART_WIDTH,
    height: 240,
  });
  try {
    chart.setOption({ ...option, animation: false });
    return read(chart);
  } finally {
    chart.dispose();
  }
}

describe.each(CHARTS)("$name chart", ({ firstPoint, makeOption }) => {
  test("starts the line at the left edge in the narrow layout", () => {
    const option = makeOption(true);
    if (!option) throw new Error("Expected a chart");
    const x = render(option, (chart) =>
      chart.convertToPixel({ xAxisIndex: 0 }, firstPoint),
    );
    expect(x).toBe(0);
  });

  test("keeps its wide layout inset", () => {
    const option = makeOption(false);
    if (!option) throw new Error("Expected a chart");
    const x = render(option, (chart) =>
      chart.convertToPixel({ xAxisIndex: 0 }, firstPoint),
    );
    expect(x).toBeGreaterThan(0);
  });
});

describe.each(CHARTS.filter(({ name }) => name.startsWith("market index")))(
  "$name chart's first axis label",
  ({ makeOption }) => {
    function getLabelStarts(isNarrowLayout: boolean): number[] {
      const option = makeOption(isNarrowLayout);
      if (!option) throw new Error("Expected a chart");
      const svg = render(option, (chart) => chart.renderToSVGString());
      // The x axis labels sit in the bottom row; a left-aligned label's x is its start.
      return [
        ...svg.matchAll(
          /<text\b[^>]*text-anchor="start"[^>]*\bx="([\d.]+)"[^>]*transform="translate\(([\d.]+) 2\d\d(?:\.\d+)?\)"/g,
        ),
      ].map(([, x, translateX]) => Number(x) + Number(translateX));
    }

    test("lines up with the page padding in the narrow layout", () => {
      expect(getLabelStarts(true)).toEqual([SPACE["200"]]);
    });
  },
);

test("hides a date label that would crowd the inset first label", () => {
  const option = makeMarketIndexHistoricalChartOption(
    DATES,
    VALUES,
    PREVIOUS_VALUES,
    true,
  );
  // 10/08 would sit less than SPACE["300"] after the first label.
  const svg = render(option, (chart) => chart.renderToSVGString());
  const labels = [...svg.matchAll(/>(\d\d\/\d\d)<\/text>/g)].map(([, label]) => label);
  expect(labels[0]).toBe("10/01");
  expect(labels).not.toContain("10/08");
  expect(labels.length).toBeGreaterThan(2);
});

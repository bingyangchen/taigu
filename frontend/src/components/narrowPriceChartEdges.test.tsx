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
const PRICE_LABEL_COLUMN_MIN_WIDTH = 48;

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
  lastPoint: string | number;
  makeOption: (isNarrowLayout: boolean) => EChartsOption | null;
}[] = [
  {
    name: "market index intraday",
    firstPoint: 0,
    lastPoint: 270,
    makeOption: (isNarrowLayout) =>
      makeMarketIndexIntradayChartOption(buildIntradayData(), 102, isNarrowLayout),
  },
  {
    name: "market index historical",
    firstPoint: DATES[0],
    lastPoint: DATES[DATES.length - 1],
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
    lastPoint: 270,
    makeOption: (isNarrowLayout) =>
      makeStockIntradayChartOption(buildIntradayData(), 102, isNarrowLayout),
  },
  {
    name: "stock historical",
    firstPoint: DATES[0],
    lastPoint: DATES[DATES.length - 1],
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

function render<T>(
  option: EChartsOption,
  read: (chart: echarts.ECharts) => T,
  width = PHONE_CHART_WIDTH,
): T {
  const chart = echarts.init(null, null, {
    renderer: "svg",
    ssr: true,
    width,
    height: 240,
  });
  try {
    chart.setOption({ ...option, animation: false });
    return read(chart);
  } finally {
    chart.dispose();
  }
}

interface Label {
  text: string;
  anchor: string;
  x: number;
}

function getLabels(option: EChartsOption | null, width = PHONE_CHART_WIDTH): Label[] {
  if (!option) throw new Error("Expected a chart");
  const svg = render(option, (chart) => chart.renderToSVGString(), width);
  return [...svg.matchAll(/<text\b([^>]*)>([^<]*)<\/text>/g)].map(
    ([, attributes, text]) => ({
      text,
      anchor: /text-anchor="(\w+)"/.exec(attributes)?.[1] ?? "start",
      x:
        Number(/translate\(([\d.e-]+) /.exec(attributes)?.[1] ?? 0) +
        Number(/\bx="([\d.e-]+)"/.exec(attributes)?.[1] ?? 0),
    }),
  );
}

function getTimeAxisLabels(labels: Label[]): Label[] {
  return labels
    .filter(({ text }) => /^\d\d[:/]\d\d$/.test(text))
    .sort((a, b) => a.x - b.x);
}

describe.each(CHARTS)("$name chart", ({ firstPoint, lastPoint, makeOption }) => {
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

  test("keeps the price labels apart from the line's end in the narrow layout", () => {
    const option = makeOption(true);
    if (!option) throw new Error("Expected a chart");
    const lineEnd = render(option, (chart) =>
      chart.convertToPixel({ xAxisIndex: 0 }, lastPoint),
    );
    const priceLabelStarts = getLabels(option)
      .filter(({ text }) => /^[\d,.]+$/.test(text))
      .map(({ x }) => x);
    expect(priceLabelStarts.length).toBeGreaterThan(0);
    expect(Math.min(...priceLabelStarts) - lineEnd).toBeGreaterThanOrEqual(
      SPACE["100"],
    );
    expect(PHONE_CHART_WIDTH - Math.min(...priceLabelStarts)).toBeGreaterThanOrEqual(
      PRICE_LABEL_COLUMN_MIN_WIDTH,
    );
  });
});

describe.each(
  CHARTS.filter(({ name }) => name.startsWith("market index")).flatMap((chart) =>
    [320, PHONE_CHART_WIDTH].map((width) => ({ ...chart, width })),
  ),
)(
  "$name chart's first axis label at $width px",
  ({ firstPoint, makeOption, width }) => {
    test("lines up with the page padding in the narrow layout", () => {
      const [first] = getTimeAxisLabels(getLabels(makeOption(true), width));
      const firstLabel =
        typeof firstPoint === "number"
          ? "09:00"
          : firstPoint.slice(5).replace("-", "/");
      expect(first).toEqual({ text: firstLabel, anchor: "start", x: SPACE["200"] });
    });
  },
);

test("hides a date label that would crowd the inset first label", () => {
  // 10/08 would sit less than SPACE["300"] after the first label.
  const labels = getTimeAxisLabels(
    getLabels(
      makeMarketIndexHistoricalChartOption(DATES, VALUES, PREVIOUS_VALUES, true),
    ),
  ).map(({ text }) => text);
  expect(labels[0]).toBe("10/01");
  expect(labels).not.toContain("10/08");
  expect(labels.length).toBeGreaterThan(2);
});

test("leaves out the stock chart's first date when every date is labeled in the narrow layout", () => {
  const dates = DATES.slice(0, 3);
  const values = VALUES.slice(0, 3);
  const labels = getTimeAxisLabels(
    getLabels(
      makeHistoricalPriceChartOption(
        {
          dates,
          values,
          previousValues: PREVIOUS_VALUES.slice(0, 3),
          isWaiting: false,
        },
        { dates: [], values: [] },
        true,
      ),
    ),
  ).map(({ text }) => text);
  expect(labels).toEqual(["10/02", "10/03"]);
});

test("labels the stock chart's lone date in the narrow layout", () => {
  const labels = getTimeAxisLabels(
    getLabels(
      makeHistoricalPriceChartOption(
        {
          dates: DATES.slice(0, 1),
          values: VALUES.slice(0, 1),
          previousValues: [null],
          isWaiting: false,
        },
        { dates: [], values: [] },
        true,
      ),
    ),
  ).map(({ text }) => text);
  expect(labels).toEqual(["10/01"]);
});

test("aligns the market index chart's lone date label with its point", () => {
  const option = makeMarketIndexHistoricalChartOption(
    DATES.slice(0, 1),
    VALUES.slice(0, 1),
    [null],
    true,
  );
  const point = render(option, (chart) =>
    chart.convertToPixel({ xAxisIndex: 0 }, DATES[0]),
  );
  expect(getTimeAxisLabels(getLabels(option))).toEqual([
    { text: "10/01", anchor: "start", x: point },
  ]);
});

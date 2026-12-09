/** @vitest-environment node */

import type { EChartsOption } from "echarts";
import { describe, expect, test } from "vitest";

import { renderSsrChart } from "../testing/ssrChart";
import { getDateStringList } from "../utils/date";
import { makeDateAxisLabel } from "./dateAxisLabel";
import { makeHistoricalPriceChartOption } from "./HistoricalPriceLineChart/HistoricalPriceLineChart";
import { makeMarketIndexHistoricalChartOption } from "./MarketIndexHistoricalLineChart/MarketIndexHistoricalLineChart";
import { makeCashInvestedChartOption } from "./SimpleCashInvestedLineChart/SimpleCashInvestedLineChart";

const CHART_HEIGHT = 240;
// The narrowest phone, and a wide-layout chart beside the sidebar on a small screen.
const NARROW_CHART_WIDTH = 320;
const WIDE_CHART_WIDTH = 480;

// The last `dayCount` days up to 2026-12-09.
function makeDailyDates(dayCount: number): string[] {
  return getDateStringList(new Date(2026, 11, 10 - dayCount), new Date(2026, 11, 9));
}

const DATE_CHARTS: {
  name: string;
  makeOption: (dates: string[], isNarrowLayout: boolean) => EChartsOption;
}[] = [
  {
    name: "cash invested",
    makeOption: (dates, isNarrowLayout) =>
      makeCashInvestedChartOption(
        dates,
        dates.map((_, index) => 100000 + index * 1000),
        isNarrowLayout,
      ),
  },
  {
    name: "stock historical",
    makeOption: (dates, isNarrowLayout) =>
      makeHistoricalPriceChartOption(
        {
          dates,
          values: dates.map((_, index) => 600 + index),
          previousValues: dates.map((_, index) => (index === 0 ? null : 599 + index)),
          isWaiting: false,
        },
        { dates: [], values: [] },
        isNarrowLayout,
      ),
  },
  {
    name: "market index historical",
    makeOption: (dates, isNarrowLayout) =>
      makeMarketIndexHistoricalChartOption(
        dates,
        dates.map((_, index) => 22850 + index),
        dates.map((_, index) => (index === 0 ? null : 22849 + index)),
        isNarrowLayout,
      ),
  },
];

interface DrawnLabel {
  text: string;
  left: number;
  right: number;
}

// Reads the bounds ECharts gives each x-axis label, which sit below the plot.
function getDrawnDateLabels(option: EChartsOption, width: number): DrawnLabel[] {
  return renderSsrChart(option, { width, height: CHART_HEIGHT }, (chart) =>
    chart
      .getZr()
      .storage.getDisplayList()
      // ECharts draws each line of a label's text as a TSpan.
      .filter((element) => element.type === "tspan")
      .map((element) => {
        const bounds = element.getBoundingRect().clone();
        bounds.applyTransform(element.getComputedTransform());
        return { text: String((element.style as { text: unknown }).text), bounds };
      })
      .filter(({ bounds }) => bounds.y > CHART_HEIGHT - 30)
      .map(({ text, bounds }) => ({
        text,
        left: bounds.x,
        right: bounds.x + bounds.width,
      }))
      .sort((a, b) => a.left - b.left),
  );
}

describe.each(
  DATE_CHARTS.flatMap((chart) =>
    [8, 13, 30, 91, 365, 731, 2922].flatMap((dayCount) =>
      [true, false].map((isNarrowLayout) => ({ ...chart, dayCount, isNarrowLayout })),
    ),
  ),
)(
  "$name chart of $dayCount days, isNarrowLayout: $isNarrowLayout",
  ({ makeOption, dayCount, isNarrowLayout }) => {
    test("draws every date label it picks inside the chart", () => {
      const dates = makeDailyDates(dayCount);
      const width = isNarrowLayout ? NARROW_CHART_WIDTH : WIDE_CHART_WIDTH;
      const { interval, formatter } = makeDateAxisLabel(dates, isNarrowLayout);
      const pickedLabels = dates.flatMap((date, index) =>
        interval(index) ? [formatter(date, index)] : [],
      );

      const drawnLabels = getDrawnDateLabels(makeOption(dates, isNarrowLayout), width);

      // A label hideOverlap removed would be missing here.
      expect(drawnLabels.map(({ text }) => text)).toEqual(pickedLabels);
      expect(drawnLabels[0].left).toBeGreaterThanOrEqual(0);
      expect(drawnLabels[drawnLabels.length - 1].right).toBeLessThanOrEqual(width);
    });
  },
);

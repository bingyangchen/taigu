/** @vitest-environment node */

import type { EChartsOption } from "echarts";
import { expect, test } from "vitest";

import { makeMarketIndexIntradayChartOption } from "./MarketIndexIntradayLineChart";

function buildData(prices: Record<number, number>): [number, number | null][] {
  return Array.from({ length: 271 }, (_, minute) => [minute, prices[minute] ?? null]);
}

function getLineSegments(option: EChartsOption | null) {
  if (!option || !Array.isArray(option.series)) throw new Error("Expected a chart");
  return option.series.filter(
    (series) => "lineStyle" in series && series.lineStyle?.width === 2,
  );
}

test("fills every red and green segment to the previous close", () => {
  const segments = getLineSegments(
    makeMarketIndexIntradayChartOption(buildData({ 0: 100, 150: 102 }), 101, false),
  );
  expect(segments).toHaveLength(2);
  for (const segment of segments) {
    expect(segment).toMatchObject({ areaStyle: { origin: 101 } });
  }
});

test("fills nothing without a previous close", () => {
  const segments = getLineSegments(
    makeMarketIndexIntradayChartOption(buildData({ 0: 100, 150: 102 }), null, false),
  );
  expect(segments).toHaveLength(1);
  expect(segments[0]).not.toHaveProperty("areaStyle");
});

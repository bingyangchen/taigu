/** @vitest-environment node */

import { expect, test } from "vitest";

import { makeMarketIndexLineChartOption } from "./MarketIndexLineChart";

function buildData(prices: Record<number, number>): [number, number | null][] {
  return Array.from({ length: 271 }, (_, minute) => [minute, prices[minute] ?? null]);
}

function getLineSegments(prevClosePrice: number | null) {
  const { series } = makeMarketIndexLineChartOption({
    data: buildData({ 0: 100, 150: 102 }),
    prevClosePrice,
    baselineColor: "#000",
  });
  if (!Array.isArray(series)) throw new Error("Expected chart series");
  return series.filter((item) => "lineStyle" in item && item.lineStyle?.width === 2);
}

test("fills every red and green segment to the previous close", () => {
  const segments = getLineSegments(101);
  expect(segments).toHaveLength(2);
  for (const segment of segments) {
    expect(segment).toMatchObject({ areaStyle: { origin: 101 } });
  }
});

test("fills nothing without a previous close", () => {
  const segments = getLineSegments(null);
  expect(segments).toHaveLength(1);
  expect(segments[0]).not.toHaveProperty("areaStyle");
});

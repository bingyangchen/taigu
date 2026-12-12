/** @vitest-environment node */

import { expect, test } from "vitest";

import { getSeriesData, renderSsrChart } from "./ssrChart";

test("getSeriesData reads what a rendered series drew", () => {
  const option = {
    xAxis: { type: "category" as const, data: ["a", "b", "c"] },
    yAxis: { type: "value" as const },
    series: [{ type: "line" as const, data: [1, 2, 3], showSymbol: true }],
  };

  const items = renderSsrChart(option, { width: 300, height: 150 }, (chart) => {
    const data = getSeriesData(chart);
    return Array.from({ length: data.count() }, (_, index) => ({
      raw: data.getRawDataItem(index),
      isDrawn: data.getItemGraphicEl(index) !== undefined,
    }));
  });

  expect(items).toEqual([
    { raw: 1, isDrawn: true },
    { raw: 2, isDrawn: true },
    { raw: 3, isDrawn: true },
  ]);
});

test("getSeriesData fails for a series the chart does not have", () => {
  const option = { series: [] };

  expect(() =>
    renderSsrChart(option, { width: 300, height: 150 }, (chart) =>
      getSeriesData(chart),
    ),
  ).toThrow("The chart has no series 0");
});

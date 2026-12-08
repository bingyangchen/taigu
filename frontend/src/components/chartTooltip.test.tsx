/** @vitest-environment node */

import * as echarts from "echarts";
import { expect, test } from "vitest";

import { COLORS } from "../styles/tokens";
import {
  LINE_AXIS_POINTER,
  makeChangeTooltipLine,
  makePointedDotSeries,
} from "./chartTooltip";

test.each([
  { change: 5, color: COLORS.priceUp },
  { change: -5, color: COLORS.priceDown },
  { change: 0, color: COLORS.priceFlat },
  { change: null, color: COLORS.priceFlat },
])("colors a $change change like the other change figures", ({ change, color }) => {
  expect(makeChangeTooltipLine("漲跌", change, "text")).toBe(
    `<span style="color:${color};">漲跌 text</span>`,
  );
});

test("draws the pointed dot above the axis pointer, and the pointer above the line", () => {
  const lineColor = "#123456";
  const chart = echarts.init(null, null, {
    renderer: "svg",
    ssr: true,
    width: 400,
    height: 200,
  });
  try {
    const values = [1, 3, 2];
    chart.setOption({
      animation: false,
      xAxis: { type: "category", data: ["a", "b", "c"] },
      yAxis: { type: "value" },
      series: [
        {
          type: "line",
          data: values,
          symbol: "none",
          lineStyle: { color: lineColor },
          areaStyle: { color: lineColor },
          tooltip: { show: false },
        },
        makePointedDotSeries(values, false, lineColor),
      ],
      tooltip: { trigger: "axis", axisPointer: LINE_AXIS_POINTER },
    });
    const [x, y] = chart.convertToPixel({ gridIndex: 0 }, [1, 3]);
    chart.dispatchAction({ type: "updateAxisPointer", x, y });

    // SVG paints its elements in document order.
    const svg = chart.renderToSVGString();
    const linePosition = svg.search(
      new RegExp(`<path[^>]*fill="none"[^>]*stroke="${lineColor}"`),
    );
    const pointerPosition = svg.search(
      new RegExp(`<path[^>]*stroke="${COLORS.chartAxisPointer.toLowerCase()}"`),
    );
    const dotPosition = svg.search(
      new RegExp(`<path[^>]*transform="matrix[^"]*"[^>]*fill="${lineColor}"`),
    );
    expect(linePosition).toBeGreaterThan(-1);
    expect(pointerPosition).toBeGreaterThan(linePosition);
    expect(dotPosition).toBeGreaterThan(pointerPosition);
  } finally {
    chart.dispose();
  }
});

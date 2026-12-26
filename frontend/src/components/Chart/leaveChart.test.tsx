import * as echarts from "echarts";
import { afterEach, expect, test, vi } from "vitest";

import { COLORS } from "../../styles/tokens";
import { LINE_AXIS_POINTER, makePointedDotSeries } from "../chartTooltip";
import { leaveChart } from "./leaveChart";

const SIZE = 300;
const LINE_COLOR = "#123456";

let chart: echarts.ECharts | null = null;

afterEach(() => {
  chart?.dispose();
  chart = null;
  document.body.innerHTML = "";
});

function initChart(option: echarts.EChartsOption): echarts.ECharts {
  const dom = document.createElement("div");
  document.body.append(dom);
  chart = echarts.init(dom, null, { renderer: "svg", width: SIZE, height: SIZE });
  chart.setOption({ animation: false, ...option });
  return chart;
}

// Moves the pointer as a press on the chart does.
function pointAt(target: echarts.ECharts, x: number, y: number): void {
  target.getZr().handler.dispatch("mousemove", { zrX: x, zrY: y });
}

function getSvg(target: echarts.ECharts): string {
  // zrender paints on the next animation frame unless told to paint now.
  target.getZr().flush();
  return target.getDom().querySelector("svg")?.outerHTML ?? "";
}

function countTooltipEvents(target: echarts.ECharts) {
  const counts = { showTip: 0, hideTip: 0 };
  target.on("showTip", () => {
    counts.showTip++;
  });
  target.on("hideTip", () => {
    counts.hideTip++;
  });
  return counts;
}

test("clears the tooltip, the axis pointer and the pointed dot of a line chart", () => {
  const values = [1, 3, 2];
  const lineChart = initChart({
    xAxis: { type: "category", data: ["a", "b", "c"] },
    yAxis: { type: "value" },
    series: [
      { type: "line", data: values, symbol: "none", tooltip: { show: false } },
      makePointedDotSeries(values, false, LINE_COLOR),
    ],
    tooltip: { trigger: "axis", axisPointer: LINE_AXIS_POINTER },
  });
  const counts = countTooltipEvents(lineChart);
  const pointer = `stroke="${COLORS.chartAxisPointer.toLowerCase()}"`;
  const dot = `fill="${LINE_COLOR}"`;
  const [x, y] = lineChart.convertToPixel({ gridIndex: 0 }, [1, 3]);

  pointAt(lineChart, x, y);
  expect(counts.showTip).toBeGreaterThan(0);
  expect(getSvg(lineChart)).toContain(pointer);
  expect(getSvg(lineChart)).toContain(dot);

  leaveChart(lineChart, new Event("pointerdown"));
  expect(counts.hideTip).toBeGreaterThan(0);
  expect(getSvg(lineChart)).not.toContain(pointer);
  expect(getSvg(lineChart)).not.toContain(dot);
});

test("highlights a pie slice again when it is pressed after leaving", async () => {
  const pieChart = initChart({
    tooltip: { trigger: "item" },
    series: [
      {
        type: "pie",
        center: [SIZE / 2, SIZE / 2],
        radius: [0, SIZE / 3],
        data: [{ value: 1 }, { value: 1 }],
        // Grows the slice in one frame instead of over several.
        stateAnimation: { duration: 0 },
      },
    ],
  });
  const counts = countTooltipEvents(pieChart);
  const plain = getSvg(pieChart);

  // ECharts applies the highlight on the next frame.
  pointAt(pieChart, SIZE / 2 + SIZE / 6, SIZE / 2);
  await vi.waitFor(() => expect(getSvg(pieChart)).not.toBe(plain));
  const highlighted = getSvg(pieChart);

  leaveChart(pieChart, new Event("pointerdown"));
  expect(counts.hideTip).toBeGreaterThan(0);
  await vi.waitFor(() => expect(getSvg(pieChart)).toBe(plain));

  pointAt(pieChart, SIZE / 2 + SIZE / 6, SIZE / 2);
  await vi.waitFor(() => expect(getSvg(pieChart)).toBe(highlighted));
});

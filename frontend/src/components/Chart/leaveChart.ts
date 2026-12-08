import type { ECharts } from "echarts";

/**
 * Clears what pointing at the chart left behind, the way a mouse leaving the chart
 * does: the tooltip, the axis pointer and the highlighted data point.
 */
export function leaveChart(chart: ECharts, event: Event): void {
  const handler = chart.getZr().handler;
  // Moving to a point outside the chart first makes zrender forget the hovered
  // element, so the next press on that same element highlights it again. A mouseout
  // alone keeps it, and a pie slice tapped twice would then show its tooltip without
  // growing.
  handler.dispatch("mousemove", { zrX: -1, zrY: -1 });
  // The hideTip action would close the tooltip alone, while a mouseout hides the
  // axis pointer too.
  handler.dispatch("mouseout", event);
}

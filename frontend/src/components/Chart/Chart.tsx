import type { ECharts } from "echarts";
import ReactECharts from "echarts-for-react/esm/core";
import { type ComponentProps, useEffect, useMemo, useState } from "react";

import { type ChartOption, echarts } from "./echarts";
import { leaveChart } from "./leaveChart";

type Props = Omit<
  ComponentProps<typeof ReactECharts>,
  "echarts" | "option" | "theme"
> & { option: ChartOption };

/**
 * The one way the frontend renders an ECharts chart. A press outside the chart clears
 * what a press on it left: the tooltip, the axis pointer and the highlighted data
 * point. ECharts clears them when the cursor leaves the chart, and a touch never
 * leaves, so after a tap they would stay until the next tap on the chart. The chart's
 * text takes the page's font, so callers cannot pass a theme.
 */
export default function Chart({ onChartReady, ...props }: Props) {
  const [chart, setChart] = useState<ECharts | null>(null);

  // ECharts draws on a canvas, which does not take the page's CSS font.
  const theme = useMemo(
    () => ({ textStyle: { fontFamily: getComputedStyle(document.body).fontFamily } }),
    [],
  );

  // Canvas text drawn before its font file arrives keeps the fallback font (macOS
  // Chrome, version not recorded), so the chart redraws whenever the page finishes
  // loading font files.
  useEffect(() => {
    if (!chart) return;
    const handleLoadingDone = (): void => {
      if (!chart.isDisposed()) chart.resize();
    };
    document.fonts.addEventListener("loadingdone", handleLoadingDone);
    return () => document.fonts.removeEventListener("loadingdone", handleLoadingDone);
  }, [chart]);

  useEffect(() => {
    if (!chart) return;
    let isTooltipShown = false;
    const handleShowTip = (): void => {
      isTooltipShown = true;
    };
    const handleHideTip = (): void => {
      isTooltipShown = false;
    };
    const handlePointerDown = (event: PointerEvent): void => {
      if (!isTooltipShown || chart.isDisposed()) return;
      if (event.target instanceof Node && chart.getDom().contains(event.target)) return;
      leaveChart(chart, event);
    };
    chart.on("showTip", handleShowTip);
    chart.on("hideTip", handleHideTip);
    document.addEventListener("pointerdown", handlePointerDown, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, { capture: true });
      if (chart.isDisposed()) return;
      chart.off("showTip", handleShowTip);
      chart.off("hideTip", handleHideTip);
    };
  }, [chart]);

  return (
    <ReactECharts
      {...props}
      echarts={echarts}
      theme={theme}
      onChartReady={(instance) => {
        setChart(instance);
        onChartReady?.(instance);
      }}
    />
  );
}

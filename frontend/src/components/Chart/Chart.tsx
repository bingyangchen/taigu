import type { ECharts } from "echarts";
import ReactECharts from "echarts-for-react";
import { type ComponentProps, useEffect, useState } from "react";

/**
 * The one way the frontend renders an ECharts chart. A press outside the chart clears
 * what a press on it left: the tooltip, the axis pointer and the highlighted data
 * point. ECharts clears them when the cursor leaves the chart, and a touch never
 * leaves, so after a tap they would stay until the next tap on the chart.
 */
export default function Chart({
  onChartReady,
  ...props
}: ComponentProps<typeof ReactECharts>) {
  const [chart, setChart] = useState<ECharts | null>(null);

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
      // The hideTip action would close the tooltip alone, so tell ECharts that the
      // cursor left, as a mouse leaving the chart does.
      chart.getZr().handler.dispatch("mouseout", event);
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
      onChartReady={(instance) => {
        setChart(instance);
        onChartReady?.(instance);
      }}
    />
  );
}

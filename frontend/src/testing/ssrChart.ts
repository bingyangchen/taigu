import * as echarts from "echarts";

/**
 * Renders an option to SVG without a DOM and without animation, so a test can read
 * where ECharts places things. The app draws on a canvas at the container's size,
 * so positions only compare with others from the same render.
 */
export function renderSsrChart<T>(
  option: echarts.EChartsOption,
  size: { width: number; height: number },
  read: (chart: echarts.ECharts) => T,
): T {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, ...size });
  try {
    chart.setOption({ ...option, animation: false });
    return read(chart);
  } finally {
    chart.dispose();
  }
}

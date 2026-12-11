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

/** The part of ECharts' data of a rendered series that tests read. */
export interface RenderedSeriesData {
  /** How many items the series drew from, after any dataset transform. */
  count: () => number;

  /** The item at `index` as the series received it, such as `[x, y]`. */
  getRawDataItem: (index: number) => unknown;

  /** The shape drawn for the item at `index`, such as a line's symbol, if any. */
  getItemGraphicEl: (
    index: number,
  ) => { x: number; y: number; ignore?: boolean; invisible?: boolean } | undefined;
}

/** ECharts' model, which its public types leave out. */
interface ChartWithModel {
  getModel: () => {
    getSeriesByIndex: (
      index: number,
    ) => { getData: () => RenderedSeriesData } | undefined;
  };
}

/**
 * The data that ECharts made of series `seriesIndex` of a chart that `renderSsrChart`
 * rendered: what it draws, such as a histogram's bins, and the shape of each item.
 */
export function getSeriesData(
  chart: echarts.ECharts,
  seriesIndex = 0,
): RenderedSeriesData {
  const series = (chart as unknown as ChartWithModel)
    .getModel()
    .getSeriesByIndex(seriesIndex);
  if (series === undefined) throw new Error(`The chart has no series ${seriesIndex}`);
  return series.getData();
}

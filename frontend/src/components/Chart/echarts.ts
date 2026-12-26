import {
  BarChart,
  type BarSeriesOption,
  LineChart,
  type LineSeriesOption,
  PieChart,
  type PieSeriesOption,
} from "echarts/charts";
import {
  DatasetComponent,
  type DatasetComponentOption,
  GridComponent,
  type GridComponentOption,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  type TooltipComponentOption,
} from "echarts/components";
import * as echarts from "echarts/core";
import { LegacyGridContainLabel } from "echarts/features";
import { CanvasRenderer } from "echarts/renderers";

// The parts of ECharts that Taigu's charts use, so that the build leaves out the rest,
// which is almost half of the library. A chart that needs another part registers it
// here and adds its option to `ChartOption`; in development, ECharts logs an error for
// a part that an option uses and nobody registered.
echarts.use([
  BarChart,
  LineChart,
  PieChart,
  DatasetComponent,
  GridComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TooltipComponent,
  // For a grid's `containLabel`.
  LegacyGridContainLabel,
  CanvasRenderer,
]);

/** The option of a chart that uses only what this module registers. */
export type ChartOption = echarts.ComposeOption<
  | BarSeriesOption
  | LineSeriesOption
  | PieSeriesOption
  | DatasetComponentOption
  | GridComponentOption
  | TooltipComponentOption
>;

export { echarts };

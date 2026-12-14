import type { EChartsOption } from "echarts";
import * as echarts from "echarts";
import * as ecStat from "echarts-stat";

import { COLORS, FONT_SIZES } from "../../styles/tokens";
import type { InventoryLot } from "../../types";
import Chart from "../Chart/Chart";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
echarts.registerTransform((ecStat as any).transform.histogram);

interface Props {
  lots: InventoryLot[];
}

const AXIS_NAME_TEXT_STYLE = {
  color: COLORS.textSecondary,
  fontSize: FONT_SIZES.chartTick,
};

export default function InventoryHistogram({ lots }: Props) {
  return (
    <Chart
      option={makeInventoryHistogramOption(lots)}
      style={{ height: "100%", width: "100%" }}
      notMerge={true}
    />
  );
}

function makeInventoryHistogramOption(lots: InventoryLot[]): EChartsOption {
  if (lots.length === 0) return {};
  return {
    backgroundColor: "transparent",
    // Room above for the y axis's name and below the tick labels for the x axis's.
    grid: { left: 42, top: 28, right: 12, bottom: 44, containLabel: false },
    dataset: [
      // ecStat bins one row per share, so each share of a lot is a row.
      {
        source: lots.flatMap((lot) =>
          Array.from({ length: lot.quantity }, () => [lot.price]),
        ),
      },
      { transform: { type: "ecStat:histogram", config: { method: "sturges" } } },
    ],
    // ui-guidelines.md: a chart names its units on its axes.
    xAxis: {
      type: "category",
      name: "買進價格（元）",
      nameLocation: "end",
      nameGap: 0,
      nameTextStyle: {
        ...AXIS_NAME_TEXT_STYLE,
        align: "right",
        verticalAlign: "top",
        padding: [24, 0, 0, 0],
      },
      axisLabel: {
        color: COLORS.textSecondary,
        fontSize: FONT_SIZES.chartTick,
        hideOverlap: true,
      },
      axisLine: { show: true, lineStyle: { color: COLORS.borderDefault, width: 1 } },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      name: "股數",
      nameLocation: "end",
      nameGap: 12,
      nameTextStyle: { ...AXIS_NAME_TEXT_STYLE, align: "right" },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: {
        color: COLORS.textSecondary,
        fontSize: FONT_SIZES.chartTick,
        formatter: (value: number) => {
          if (value >= 1_000) return Math.round(value / 1_000) + "K";
          return value.toString();
        },
      },
    },
    series: [
      {
        type: "bar",
        datasetIndex: 1,
        itemStyle: { color: COLORS.chartAccentSoft, borderRadius: [3, 3, 0, 0] },
        // A gap, not a border in the card's color, keeps the bins apart: the gap shows
        // whatever is behind the chart, which on the narrow layout is not the card.
        barCategoryGap: 2,
      },
    ],
    tooltip: {
      show: true,
      trigger: "axis",
      axisPointer: { type: "shadow", shadowStyle: { color: COLORS.chartAccentWash } },
      backgroundColor: COLORS.bgSurface,
      borderColor: COLORS.borderDefault,
      borderWidth: 1,
      textStyle: { color: COLORS.textPrimary, fontSize: FONT_SIZES.xs },
      formatter: (params: unknown) => {
        if (!Array.isArray(params) || params.length === 0) return "";
        const param = params[0] as { value: number[] };
        return `${param.value[4] ?? ""}<br/>數量: ${param.value[1] ?? 0}`;
      },
    },
  };
}

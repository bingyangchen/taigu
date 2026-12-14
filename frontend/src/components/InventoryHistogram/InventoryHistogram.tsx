import type { EChartsOption } from "echarts";

import { COLORS, FONT_SIZES } from "../../styles/tokens";
import type { InventoryLot } from "../../types";
import Chart from "../Chart/Chart";
import { type InventoryBin, makeInventoryBins } from "./bins";

interface Props {
  lots: InventoryLot[];
}

const SINGLE_BAR_MAX_WIDTH = 48;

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
  const bins = makeInventoryBins(lots);
  if (bins.length === 0) return {};
  return {
    backgroundColor: "transparent",
    // Room above for the y axis's name and below the tick labels for the x axis's.
    grid: { left: 42, top: 28, right: 12, bottom: 44, containLabel: false },
    dataset: { source: bins.map((bin) => [formatPriceRange(bin), bin.shares]) },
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
        itemStyle: { color: COLORS.chartAccentSoft, borderRadius: [3, 3, 0, 0] },
        // A gap, not a border in the card's color, keeps the bins apart: the gap shows
        // whatever is behind the chart, which on the narrow layout is not the card.
        barCategoryGap: 2,
        // A lone bar would span the whole chart. Bins of a range keep touching, as a
        // histogram's bars do.
        barMaxWidth: bins.length === 1 ? SINGLE_BAR_MAX_WIDTH : undefined,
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
        const param = params[0] as { value: [string, number] };
        return `${param.value[0]}<br/>數量: ${param.value[1].toLocaleString()}`;
      },
    },
  };
}

// A bin holds its low price but not its high one, which starts the next bin.
function formatPriceRange({ low, high }: InventoryBin): string {
  return low === high ? formatPrice(low) : `${formatPrice(low)}–${formatPrice(high)}`;
}

// ui-guidelines.md: thousands separators. Every decimal of a bin's edge is kept, where
// toLocaleString() alone would round to three.
function formatPrice(price: number): string {
  return price.toLocaleString(undefined, { maximumFractionDigits: 20 });
}

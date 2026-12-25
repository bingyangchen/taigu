import type { EChartsOption } from "echarts";

import { COLORS } from "../../styles/tokens";
import { roundAmount } from "../../utils/amount";
import Chart from "../Chart/Chart";

interface Props {
  /** Null for a holding without a price, which gets no block (HOLD-R9). */
  sidMarketValueMap: { [sid: string]: number | null };
  totalMarketValue: number | null;
}

export default function MarketValuePieChart({
  sidMarketValueMap,
  totalMarketValue,
}: Props) {
  return (
    <Chart
      option={
        totalMarketValue !== null && totalMarketValue > 0
          ? makeMarketValuePieChartOption(sidMarketValueMap, totalMarketValue)
          : EMPTY_RING_OPTION
      }
      style={{ height: "100%", width: "100%" }}
    />
  );
}

const RING_RADIUS = ["65%", "95%"];

// HOLD-R9.2: holdings without a price yet draw the ring with no blocks.
const EMPTY_RING_OPTION: EChartsOption = {
  series: [
    {
      type: "pie",
      radius: RING_RADIUS,
      silent: true,
      label: { show: false },
      data: [{ value: 1, itemStyle: { color: COLORS.chartTrack } }],
    },
  ],
};

function makeMarketValuePieChartOption(
  sidMarketValueMap: Props["sidMarketValueMap"],
  totalMarketValue: number,
): EChartsOption {
  const data = Object.entries(sidMarketValueMap)
    .flatMap(([name, value]) => (value === null ? [] : [{ name, value }]))
    .sort((a, b) => b.value - a.value);

  return {
    tooltip: {
      trigger: "item",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      formatter: (params: any) => {
        const percentage =
          totalMarketValue > 0
            ? ((params.value / totalMarketValue) * 100).toFixed(2)
            : "0.00";
        return `${params.name}<br/>市值: $${roundAmount(params.value).toLocaleString()}<br/>占比: ${percentage}%`;
      },
    },
    series: [
      {
        type: "pie",
        radius: RING_RADIUS,
        padAngle: 5,
        avoidLabelOverlap: false,
        itemStyle: { borderRadius: 10 },
        label: { show: false },
        emphasis: { label: { show: false } },
        data: data,
      },
    ],
    color: COLORS.chartCategories,
  };
}

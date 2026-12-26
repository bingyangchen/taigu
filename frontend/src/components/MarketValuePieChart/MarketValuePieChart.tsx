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
      option={makeMarketValuePieChartOption(sidMarketValueMap, totalMarketValue ?? 0)}
      style={{ height: "100%", width: "100%" }}
    />
  );
}

const BLOCK_PAD_ANGLE = 5;
const BLOCK_BORDER_RADIUS = 10;

// HOLD-R9.2: holdings without a price yet draw the ring with no blocks.
const EMPTY_RING_DATA = [{ value: 1, itemStyle: { color: COLORS.chartTrack } }];

/**
 * ECharts merges each option into the one before, which keeps an open tooltip open
 * when a price changes (HOLD-R9.7). A key that only one of the two states set would
 * stay in effect in the other, so both states set the same keys.
 */
function makeMarketValuePieChartOption(
  sidMarketValueMap: Props["sidMarketValueMap"],
  totalMarketValue: number,
): EChartsOption {
  const hasBlocks = totalMarketValue > 0;
  return {
    tooltip: {
      trigger: "item",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      formatter: (params: any) => {
        const percentage = ((params.value / totalMarketValue) * 100).toFixed(2);
        return `${params.name}<br/>市值: $${roundAmount(params.value).toLocaleString()}<br/>占比: ${percentage}%`;
      },
    },
    series: [
      {
        type: "pie",
        radius: ["65%", "95%"],
        silent: !hasBlocks,
        padAngle: hasBlocks ? BLOCK_PAD_ANGLE : 0,
        avoidLabelOverlap: false,
        itemStyle: { borderRadius: hasBlocks ? BLOCK_BORDER_RADIUS : 0 },
        label: { show: false },
        emphasis: { label: { show: false } },
        data: hasBlocks ? makeBlocks(sidMarketValueMap) : EMPTY_RING_DATA,
      },
    ],
    color: COLORS.chartCategories,
  };
}

function makeBlocks(sidMarketValueMap: Props["sidMarketValueMap"]) {
  return Object.entries(sidMarketValueMap)
    .flatMap(([name, value]) => (value === null ? [] : [{ name, value }]))
    .sort((a, b) => b.value - a.value);
}

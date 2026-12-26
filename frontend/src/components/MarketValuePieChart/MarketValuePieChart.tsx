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
  if (!totalMarketValue) return <EmptyRing />;
  return (
    <Chart
      option={makeMarketValuePieChartOption(sidMarketValueMap, totalMarketValue)}
      style={{ height: "100%", width: "100%" }}
    />
  );
}

// In percent of the largest circle that fits, as ECharts measures a pie's radius.
const INNER_RADIUS = 65;
const OUTER_RADIUS = 95;

/**
 * The pie's ring with no blocks, for holdings without a price yet (HOLD-R9.2). The chart
 * does not draw it: ECharts merges a new option into the last one, so the blocks would
 * keep the ring's settings, and `notMerge` would close an open tooltip (HOLD-R9.7).
 */
function EmptyRing() {
  return (
    <svg viewBox="-100 -100 200 200" width="100%" height="100%" aria-hidden="true">
      <circle
        r={(INNER_RADIUS + OUTER_RADIUS) / 2}
        fill="none"
        stroke={COLORS.chartTrack}
        strokeWidth={OUTER_RADIUS - INNER_RADIUS}
      />
    </svg>
  );
}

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
        const percentage = ((params.value / totalMarketValue) * 100).toFixed(2);
        return `${params.name}<br/>市值: $${roundAmount(params.value).toLocaleString()}<br/>占比: ${percentage}%`;
      },
    },
    series: [
      {
        type: "pie",
        radius: [`${INNER_RADIUS}%`, `${OUTER_RADIUS}%`],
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

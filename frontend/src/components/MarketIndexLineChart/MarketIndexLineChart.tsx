import type { EChartsOption } from "echarts";
import ReactECharts from "echarts-for-react";

import { COLORS } from "../../styles/tokens";
import { MARKET_CLOSE_MINUTE } from "../../utils/marketIndex";
import { makePreviousCloseAreaStyle } from "../intradayTrend";
import {
  getChartPreviousClose,
  getMarketIndexMaxPrice,
  getMarketIndexMinPrice,
  splitMarketIndexDataIntoColoredSegments,
} from "./marketIndexChartData";

interface Props {
  data: [number, number | null][];
  prevClosePrice: number | null;
  // The color of the previous close's line, so the line stays visible on whatever
  // background the caller sets.
  baselineColor?: string;
}

export default function MarketIndexLineChart(props: Props) {
  return (
    props.data.length > 0 && (
      <ReactECharts
        option={makeMarketIndexLineChartOption(props)}
        style={{ height: "100%", width: "100%" }}
        notMerge={true}
      />
    )
  );
}

export function makeMarketIndexLineChartOption(props: Props): EChartsOption {
  const { data } = props;
  const prevClosePrice = getChartPreviousClose(props.prevClosePrice);
  const segments = splitMarketIndexDataIntoColoredSegments(data, prevClosePrice);
  const minPrice = getMarketIndexMinPrice(data, prevClosePrice);
  const maxPrice = getMarketIndexMaxPrice(data, prevClosePrice);

  return {
    backgroundColor: "transparent",
    grid: { left: 0, top: 0, right: 0, bottom: 0, containLabel: false },
    xAxis: {
      type: "value",
      min: 0,
      max: MARKET_CLOSE_MINUTE,
      show: false,
      axisLabel: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
    },
    yAxis: {
      type: "value",
      show: false,
      min: minPrice * 0.999,
      max: maxPrice * 1.001,
      axisLabel: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
      scale: true,
    },
    series: [
      ...segments.map((segment) => ({
        type: "line" as const,
        data: segment.data,
        connectNulls: true,
        symbol: data.length === 1 ? "circle" : "none",
        itemStyle: { color: segment.color },
        lineStyle: { color: segment.color, width: 2 },
        ...(prevClosePrice === null
          ? {}
          : { areaStyle: makePreviousCloseAreaStyle(segment, prevClosePrice) }),
      })),
      ...(prevClosePrice === null
        ? []
        : [
            {
              type: "line" as const,
              data: [],
              markLine: {
                silent: true,
                symbol: "none",
                lineStyle: {
                  color: props.baselineColor ?? COLORS.borderDefault,
                  width: 1,
                  type: "solid" as const,
                },
                data: [{ yAxis: prevClosePrice }],
                label: { show: false },
              },
            },
          ]),
    ],
    tooltip: { show: false },
    animation: false,
  };
}

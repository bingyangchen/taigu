/** @vitest-environment node */
import * as echarts from "echarts";
import { test } from "vitest";
import { makeMarketIndexIntradayChartOption } from "./MarketIndexIntradayLineChart/MarketIndexIntradayLineChart";
import { makeStockIntradayChartOption } from "./StockIntradayLineChart/StockIntradayLineChart";

function buildData(prices: Record<number, number>): [number, number | null][] {
  return Array.from({ length: 271 }, (_, minute) => [minute, prices[minute] ?? null]);
}
function svg(option: any) {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 400, height: 200 });
  chart.setOption({ ...option, animation: false });
  const s = chart.renderToSVGString();
  const px = chart.convertToPixel({ yAxisIndex: 0 }, 100);
  chart.dispose();
  return { s, px };
}
test("probe", () => {
  for (const [name, opt] of [
    ["stock", makeStockIntradayChartOption(buildData({ 0: 99, 30: 98, 60: 101, 90: 103, 150: 100, 200: 97, 270: 99 }), 100, false)],
    ["index", makeMarketIndexIntradayChartOption(buildData({ 0: 99, 30: 98, 60: 101, 90: 103, 150: 100, 200: 97, 270: 99 }), 100, false)],
    ["index-null-prev", makeMarketIndexIntradayChartOption(buildData({ 0: 99, 90: 103 }), null, false)],
    ["single", makeMarketIndexIntradayChartOption(buildData({ 30: 101 }), 100, false)],
    ["flat", makeStockIntradayChartOption(buildData({ 0: 100, 270: 100 }), 100, false)],
  ] as const) {
    const { s, px } = svg(opt);
    console.log("=== " + name + " y(100)=" + px);
    for (const m of s.matchAll(/<path [^>]*>/g)) if (/fill="url|fill-opacity|linearGradient/.test(m[0]) || /stroke-width="2"/.test(m[0])) console.log(m[0].slice(0, 400));
    for (const m of s.matchAll(/<linearGradient[\s\S]*?<\/linearGradient>/g)) console.log(m[0]);
  }
});

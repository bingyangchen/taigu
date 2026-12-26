import { getConfig, render, waitFor } from "@testing-library/react";
import type { ECharts } from "echarts";
import type { ComponentProps } from "react";
import { expect, test, vi } from "vitest";

import MarketValuePieChart from "./MarketValuePieChart";

type Props = ComponentProps<typeof MarketValuePieChart>;

const SIZE = 300;

const WITHOUT_PRICES: Props = {
  sidMarketValueMap: { "2330": null, "0050": null },
  totalMarketValue: null,
};
const WITH_PRICES: Props = {
  sidMarketValueMap: { "2330": 300_000, "0050": 100_000 },
  totalMarketValue: 400_000,
};

let readyChart: ECharts | null = null;

// What stays from one option to the next is up to ECharts, so these tests draw real
// charts. jsdom has no canvas and lays nothing out, hence SVG and a fixed size.
vi.mock("echarts-for-react", async (importOriginal) => {
  const { default: ReactECharts } =
    await importOriginal<typeof import("echarts-for-react")>();
  return {
    default: ({ onChartReady, ...props }: ComponentProps<typeof ReactECharts>) => (
      <ReactECharts
        {...props}
        opts={{ renderer: "svg", width: SIZE, height: SIZE }}
        onChartReady={(chart: ECharts) => {
          readyChart = chart;
          onChartReady?.(chart);
        }}
      />
    ),
  };
});

// ECharts estimates text sizes when it gets no canvas context. jsdom has none to give
// and warns each time it is asked.
HTMLCanvasElement.prototype.getContext = () => null;

// jsdom has no FontFaceSet; a bare event target stands in for document.fonts.
Object.defineProperty(document, "fonts", { value: new EventTarget() });

async function renderPieChart(props: Props) {
  readyChart = null;
  const { rerender } = render(<MarketValuePieChart {...props} />);
  const chart = await waitFor(() => {
    if (!readyChart) throw new Error("Expected the chart to be ready");
    return readyChart;
  });
  return {
    chart,
    update: (nextProps: Props) => rerender(<MarketValuePieChart {...nextProps} />),
  };
}

// The largest block starts at the top and goes clockwise, so 2330's covers the right
// half of the ring. Blocks grow from nothing, so the point is on none at first.
async function pointAt2330(chart: ECharts): Promise<void> {
  // Testing Library's `waitFor` would hang: it runs the callback again whenever the DOM
  // changes, and moving the cursor changes the DOM.
  await vi.waitFor(
    () => {
      chart.getZr().handler.dispatch("mousemove", { zrX: SIZE * 0.9, zrY: SIZE / 2 });
      expect(chart.getDom()).toHaveTextContent("2330");
    },
    // Vitest's wait gives up after 1 s, too soon on a busy machine.
    { timeout: getConfig().asyncUtilTimeout },
  );
}

test("[HOLD-R9.5] shows a block's tooltip when prices arrive after the ring is drawn", async () => {
  const { chart, update } = await renderPieChart(WITHOUT_PRICES);
  update(WITH_PRICES);

  await pointAt2330(chart);
  expect(chart.getDom()).toHaveTextContent("2330市值: $300,000占比: 75.00%");
});

test("[HOLD-R9.7] keeps the tooltip open with new numbers when a price changes", async () => {
  const { chart, update } = await renderPieChart(WITH_PRICES);
  await pointAt2330(chart);
  expect(chart.getDom()).toHaveTextContent("2330市值: $300,000占比: 75.00%");

  update({
    sidMarketValueMap: { "2330": 310_000, "0050": 100_000 },
    totalMarketValue: 410_000,
  });
  await waitFor(() =>
    expect(chart.getDom()).toHaveTextContent("2330市值: $310,000占比: 75.61%"),
  );
});

test("draws the same ring after blocks as on a new chart", async () => {
  // Selling the only holding with a price can leave holdings without one. A gap or
  // rounded corners left from the blocks would make the ring look like a block.
  const { chart: newChart } = await renderPieChart(WITHOUT_PRICES);
  const { chart, update } = await renderPieChart(WITH_PRICES);
  update(WITHOUT_PRICES);

  expect(chart.getOption().series).toEqual(newChart.getOption().series);
});

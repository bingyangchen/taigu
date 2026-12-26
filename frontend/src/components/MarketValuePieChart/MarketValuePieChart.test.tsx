import { getConfig, render, screen, waitFor } from "@testing-library/react";
import type { ECharts } from "echarts";
import { SVGRenderer } from "echarts/renderers";
import type { ComponentProps } from "react";
import { beforeEach, expect, test, vi } from "vitest";

import { echarts } from "../Chart/echarts";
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

// What an update does to a block and its tooltip is up to ECharts, so these tests draw
// real charts. jsdom has no canvas and lays nothing out, hence SVG and a fixed size.
vi.mock("echarts-for-react/esm/core", async (importOriginal) => {
  const { default: ReactECharts } =
    await importOriginal<typeof import("echarts-for-react/esm/core")>();
  return {
    default: ({ onChartReady, ...props }: ComponentProps<typeof ReactECharts>) => (
      <div data-testid="chart">
        <ReactECharts
          {...props}
          opts={{ renderer: "svg", width: SIZE, height: SIZE }}
          onChartReady={(chart: ECharts) => {
            readyChart = chart;
            onChartReady?.(chart);
          }}
        />
      </div>
    ),
  };
});

echarts.use(SVGRenderer);

// ECharts estimates text sizes when it gets no canvas context. jsdom has none to give
// and warns each time it is asked.
HTMLCanvasElement.prototype.getContext = () => null;

// jsdom has no FontFaceSet; a bare event target stands in for document.fonts.
Object.defineProperty(document, "fonts", { value: new EventTarget() });

beforeEach(() => {
  readyChart = null;
});

function waitForReadyChart(): Promise<ECharts> {
  return waitFor(() => {
    if (!readyChart) throw new Error("Expected the chart to be ready");
    return readyChart;
  });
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
  const { rerender } = render(<MarketValuePieChart {...WITHOUT_PRICES} />);
  // A chart that drew the ring would keep the ring's settings on the blocks.
  expect(screen.queryByTestId("chart")).not.toBeInTheDocument();
  rerender(<MarketValuePieChart {...WITH_PRICES} />);

  const chart = await waitForReadyChart();
  await pointAt2330(chart);
  expect(chart.getDom()).toHaveTextContent("2330市值: $300,000占比: 75.00%");
});

test("[HOLD-R9.7] keeps the tooltip open with new numbers when a price changes", async () => {
  const { rerender } = render(<MarketValuePieChart {...WITH_PRICES} />);
  const chart = await waitForReadyChart();
  await pointAt2330(chart);
  expect(chart.getDom()).toHaveTextContent("2330市值: $300,000占比: 75.00%");

  rerender(
    <MarketValuePieChart
      sidMarketValueMap={{ "2330": 310_000, "0050": 100_000 }}
      totalMarketValue={410_000}
    />,
  );
  await waitFor(() =>
    expect(chart.getDom()).toHaveTextContent("2330市值: $310,000占比: 75.61%"),
  );
});

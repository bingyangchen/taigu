import { render } from "@testing-library/react";
import type { EChartsOption } from "echarts";
import { beforeEach, expect, test, vi } from "vitest";

import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import StockIntradayLineChart, {
  makeStockIntradayChartOption,
} from "./StockIntradayLineChart";

let renderedOption: EChartsOption | null = null;

vi.mock("echarts-for-react", () => ({
  default: ({ option }: { option: EChartsOption }) => {
    renderedOption = option;
    return <div data-testid="chart" />;
  },
}));

beforeEach(() => {
  renderedOption = null;
  mockViewport(DESKTOP);
});

function buildData(prices: Record<number, number>): [number, number | null][] {
  return Array.from({ length: 271 }, (_, minute) => [minute, prices[minute] ?? null]);
}

test.each([
  { viewport: DESKTOP, isNarrowLayout: false },
  { viewport: PHONE_PORTRAIT, isNarrowLayout: true },
])(
  "draws the option that makeStockIntradayChartOption builds for a $viewport.width px wide viewport",
  ({ viewport, isNarrowLayout }) => {
    // The tooltip tests call the option builder directly, so this checks that the
    // chart on the page uses the same option.
    mockViewport(viewport);
    const data = buildData({ 0: 100, 150: 102 });
    const { getByTestId } = render(
      <StockIntradayLineChart data={data} prevClosePrice={101} />,
    );

    expect(getByTestId("chart")).toBeInTheDocument();
    expect(JSON.stringify(renderedOption)).toBe(
      JSON.stringify(makeStockIntradayChartOption(data, 101, isNarrowLayout)),
    );
  },
);

test("draws nothing without quotes", () => {
  const { container } = render(
    <StockIntradayLineChart data={buildData({})} prevClosePrice={101} />,
  );

  expect(container).toBeEmptyDOMElement();
  expect(renderedOption).toBeNull();
});

test("fills every red and green segment to the previous close", () => {
  const option = makeStockIntradayChartOption(
    buildData({ 0: 100, 150: 102 }),
    101,
    false,
  );
  if (!option || !Array.isArray(option.series)) throw new Error("Expected a chart");
  const segments = option.series.filter(
    (series) => "lineStyle" in series && series.lineStyle?.width === 2,
  );
  expect(segments).toHaveLength(2);
  for (const segment of segments) {
    expect(segment).toMatchObject({ areaStyle: { origin: 101 } });
  }
});

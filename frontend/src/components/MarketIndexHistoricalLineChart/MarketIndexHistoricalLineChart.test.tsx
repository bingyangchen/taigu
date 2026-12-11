/** @vitest-environment node */

import { expect, test } from "vitest";

import { renderSsrChart } from "../../testing/ssrChart";
import { makeMarketIndexHistory, makeMarketIndexQuote } from "../../utils/marketIndex";
import { makeMarketIndexHistoricalChartOption } from "./MarketIndexHistoricalLineChart";

const NO_QUOTE = makeMarketIndexQuote({}, null);

function makeClosingPrices(count: number): Record<string, number> {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10),
      22850 + index * 5,
    ]),
  );
}

function getTooltips(
  closingPrices: Record<string, number>,
  days: number,
  today: string,
) {
  const { dates, values, previousValues } = makeMarketIndexHistory(
    closingPrices,
    NO_QUOTE,
    days,
    today,
  );
  const { tooltip } = makeMarketIndexHistoricalChartOption(
    dates,
    values,
    previousValues,
    false,
  );
  if (!tooltip || Array.isArray(tooltip) || typeof tooltip.formatter !== "function") {
    throw new Error("Expected a tooltip formatter");
  }
  const { formatter } = tooltip;
  return dates.map((date, dataIndex) => {
    const content = formatter(
      [{ name: date, value: values[dataIndex], dataIndex }] as never,
      "",
      () => {},
    );
    if (typeof content !== "string") throw new Error("Expected tooltip text");
    return content.split("<br/>").map((line) => line.replace(/<[^>]*>/g, ""));
  });
}

test("[MKT-R15.3] compares the first point of a range with the close before the range", () => {
  const tooltips = getTooltips(makeClosingPrices(31), 30, "2026-10-31");
  expect(tooltips).toHaveLength(30);
  expect(tooltips[0]).toEqual([
    "2026/10/02",
    "指數 22,855",
    "漲跌 ▲5 (0.02%)",
    "區間漲跌 0 (0.00%)",
  ]);
  expect(tooltips[1]).toEqual([
    "2026/10/03",
    "指數 22,860",
    "漲跌 ▲5 (0.02%)",
    "區間漲跌 ▲5 (0.02%)",
  ]);
});

test("[MKT-R15.4] shows no change for the earliest close", () => {
  const tooltips = getTooltips(makeClosingPrices(10), Infinity, "2026-10-10");
  expect(tooltips).toHaveLength(10);
  expect(tooltips[0]).toEqual([
    "2026/10/01",
    "指數 22,850",
    "漲跌 -- (--)",
    "區間漲跌 0 (0.00%)",
  ]);
});

test("[MKT-R15.5] compares each point with the first point of the range", () => {
  const tooltips = getTooltips(
    {
      "2026-10-01": 22800,
      "2026-10-02": 22850,
      "2026-10-05": 22855,
      "2026-10-06": 23000,
    },
    30,
    "2026-10-06",
  );
  expect(tooltips[3]).toEqual([
    "2026/10/06",
    "指數 23,000",
    "漲跌 ▲145 (0.63%)",
    "區間漲跌 ▲200 (0.88%)",
  ]);
});

test("[MKT-R15.2] draws the lone latest intraday point without a pointer", () => {
  const quote = makeMarketIndexQuote(
    { 0: 23010, 90: 23100.5, yesterday_price: 23000, last_fluct_price: 100.5 },
    "2026-11-24",
  );
  const { dates, values, previousValues } = makeMarketIndexHistory(
    {},
    quote,
    30,
    "2026-11-24",
  );
  expect(dates).toEqual(["2026-11-24"]);
  expect(values).toEqual([23100.5]);
  const option = makeMarketIndexHistoricalChartOption(
    dates,
    values,
    previousValues,
    false,
  );

  // Nothing hovers the chart, so only a symbol the line series draws by itself shows.
  const point = renderSsrChart(option, { width: 320, height: 160 }, (chart) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (chart as any).getModel().getSeriesByIndex(0).getData();
    const symbol = data.getItemGraphicEl(0);
    return {
      isDrawn: symbol !== undefined && !symbol.ignore && !symbol.invisible,
      position: symbol ? [symbol.x, symbol.y] : null,
      pixel: chart.convertToPixel({ seriesIndex: 0 }, [0, 23100.5]),
    };
  });
  expect(point.isDrawn).toBe(true);
  expect(point.position).toEqual(point.pixel);
});

import type { LineSeriesOption } from "echarts";

import { makePointedDotSeries } from "./chartTooltip";
import type { IntradayTrendSegment } from "./intradayTrend";

/**
 * The invisible series that the intraday charts' tooltip and pointer follow. It holds
 * only the quotes, not the points where the drawn segments cross the previous close,
 * and draws the dot on the pointed quote in its segment's color.
 */
export function makeIntradayTooltipSeries(
  data: [number, number | null][],
  segments: IntradayTrendSegment[],
  isNarrowLayout: boolean,
): LineSeriesOption {
  // Each quote sits in exactly one segment as the same array, while the points where
  // the line crosses the previous close are new arrays, so the lookup goes by identity.
  const quoteToColor = new Map<[number, number | null], string>();
  for (const segment of segments) {
    for (const point of segment.data) quoteToColor.set(point, segment.color);
  }
  return makePointedDotSeries(
    data
      .filter((point): point is [number, number] => point[1] !== null)
      .map((point) => {
        const color = quoteToColor.get(point);
        return { value: point, itemStyle: { color, borderColor: color } };
      }),
    isNarrowLayout,
  );
}

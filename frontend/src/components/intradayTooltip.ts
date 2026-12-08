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
  const minuteToColor = new Map<number, string>();
  for (const segment of segments) {
    for (const [minute, price] of segment.data) {
      // A quote on the previous close also starts the next segment, but its own price
      // gives it the color of the segment it ends.
      if (price !== null && !minuteToColor.has(minute)) {
        minuteToColor.set(minute, segment.color);
      }
    }
  }
  return makePointedDotSeries(
    data
      .filter((point): point is [number, number] => point[1] !== null)
      .map((point) => {
        const color = minuteToColor.get(point[0]);
        return { value: point, itemStyle: { color, borderColor: color } };
      }),
    isNarrowLayout,
  );
}

import type { LineSeriesOption } from "echarts";

import { makePointedDotSeries } from "./chartTooltip";
import { getIntradayQuoteColor } from "./intradayTrend";

/**
 * The invisible series that the intraday charts' tooltip and pointer follow. It holds
 * only the quotes, not the points where the drawn segments cross the previous close,
 * and draws the dot on the pointed quote in its segment's color.
 */
export function makeIntradayTooltipSeries(
  data: [number, number | null][],
  prevClosePrice: number | null,
  isNarrowLayout: boolean,
): LineSeriesOption {
  return makePointedDotSeries(
    data
      .filter((point): point is [number, number] => point[1] !== null)
      .map((point) => {
        const color = getIntradayQuoteColor(point[1], prevClosePrice);
        return { value: point, itemStyle: { color, borderColor: color } };
      }),
    isNarrowLayout,
  );
}

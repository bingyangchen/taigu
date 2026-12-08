import { COLORS, TRANSPARENT_ALPHA } from "../styles/tokens";

type IntradayPoint = [number, number | null];

export interface IntradayTrendSegment {
  data: IntradayPoint[];
  color: string;
}

export const PREVIOUS_CLOSE_LINE_STYLE = {
  color: COLORS.chartMuted,
  width: 1,
  type: "dashed" as const,
};

// The gradient runs from the top of the area (offset 0) to its bottom (offset 1), so
// the color is strongest at the line and fades out at the previous close.
export function makePreviousCloseAreaStyle(
  segment: IntradayTrendSegment,
  prevClosePrice: number,
) {
  const transparent = `${segment.color}${TRANSPARENT_ALPHA}`;
  const isAbovePreviousClose = segment.data.some(
    ([, price]) => price !== null && price > prevClosePrice,
  );
  return {
    origin: prevClosePrice,
    color: {
      type: "linear" as const,
      x: 0,
      y: 0,
      x2: 0,
      y2: 1,
      colorStops: isAbovePreviousClose
        ? [
            { offset: 0, color: segment.color },
            { offset: 1, color: transparent },
          ]
        : [
            { offset: 0, color: transparent },
            { offset: 1, color: segment.color },
          ],
    },
  };
}

// A market index without a previous close draws its whole line in one color.
export const COLOR_WITHOUT_PREVIOUS_CLOSE = COLORS.chartAccent;

/**
 * The color of the segment a quote sits in: red above the previous close, green at
 * or below it, and `COLOR_WITHOUT_PREVIOUS_CLOSE` without one.
 */
export function getIntradayQuoteColor(
  price: number,
  prevClosePrice: number | null,
): string {
  if (prevClosePrice === null) return COLOR_WITHOUT_PREVIOUS_CLOSE;
  return price > prevClosePrice ? COLORS.chartUp : COLORS.chartDown;
}

/**
 * Splits an intraday line into red segments above the previous close and green
 * ones at or below it. Where the line crosses the previous close, both segments end
 * at the interpolated crossing point, even when minutes without a quote lie between
 * the two quotes.
 */
export function splitIntradayDataAtPreviousClose(
  data: IntradayPoint[],
  prevClosePrice: number,
): IntradayTrendSegment[] {
  const segments: IntradayTrendSegment[] = [];
  let segment: IntradayPoint[] = [];
  let color: string | null = null;
  let lastQuote: [number, number] | null = null;

  for (const point of data) {
    const [minute, price] = point;
    if (price === null) {
      segment.push(point);
      continue;
    }
    const pointColor = getIntradayQuoteColor(price, prevClosePrice);
    if (color !== null && lastQuote !== null && pointColor !== color) {
      // The colors differ only when the two quotes sit on opposite sides of the
      // previous close or one of them is on it, so the crossing lies between them,
      // at the last quote itself when that quote equals the previous close.
      const [lastMinute, lastPrice] = lastQuote;
      const ratio = (prevClosePrice - lastPrice) / (price - lastPrice);
      const crossing: IntradayPoint = [
        lastMinute + ratio * (minute - lastMinute),
        prevClosePrice,
      ];
      segment.push(crossing);
      segments.push({ data: segment, color });
      segment = [crossing, point];
    } else {
      segment.push(point);
    }
    color = pointColor;
    lastQuote = [minute, price];
  }

  if (color !== null) segments.push({ data: segment, color });
  return segments;
}

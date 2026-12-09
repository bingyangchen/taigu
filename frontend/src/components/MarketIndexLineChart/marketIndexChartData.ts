import { COLORS, FONT_SIZES, SPACE } from "../../styles/tokens";
import { formatIndexChange, getChangePercent } from "../../utils/marketIndex";
import { makeChangeTooltipLine, NO_CHANGE_TEXT } from "../chartTooltip";
import {
  COLOR_WITHOUT_PREVIOUS_CLOSE,
  type IntradayTrendSegment,
  splitIntradayDataAtPreviousClose,
} from "../intradayTrend";

export const MARKET_INDEX_AXIS_LABEL_STYLE = {
  color: COLORS.textSecondary,
  fontSize: FONT_SIZES.chartTick,
};
export const MARKET_INDEX_SPLIT_LINE_STYLE = { color: COLORS.borderDefault };
export const MARKET_INDEX_TOOLTIP_STYLE = {
  confine: true,
  backgroundColor: COLORS.bgSurface,
  borderColor: COLORS.borderDefault,
  borderWidth: 1,
  textStyle: { color: COLORS.textPrimary, fontSize: FONT_SIZES.xs },
};

export function makeIndexChangeTooltipLine(
  label: string,
  value: number,
  previousValue: number | null,
): string {
  if (previousValue === null) return makeChangeTooltipLine(label, null, NO_CHANGE_TEXT);
  const change = value - previousValue;
  return makeChangeTooltipLine(
    label,
    change,
    formatIndexChange(change, getChangePercent(change, previousValue)),
  );
}

const MIN_AXIS_LABEL_RICH_KEY = "min";

// The intraday chart's first time label starts at the plot's left edge (alignMinLabel),
// and makeDateAxisLabel keeps date labels clear of that edge, so the plot needs no room
// on its left; the right inset fits point labels such as "23,100.5".
export function makeMarketIndexGrid(isNarrowLayout: boolean) {
  return {
    left: isNarrowLayout ? 0 : 6,
    top: 12,
    right: 61,
    bottom: 20,
    outerBoundsMode: "none" as const,
  };
}

// When the first label sits at the screen edge, it is inset by the page padding to line
// up with the page's text. The padding around every label makes hideOverlap hide one
// that comes within SPACE["300"] of another.
export function makeMarketIndexXAxisLabel(
  formatLabel: (minute: number) => string,
  isFirstLabelAtScreenEdge: boolean,
) {
  if (!isFirstLabelAtScreenEdge) return { formatter: formatLabel };
  const sidePadding = SPACE["300"] / 2;
  return {
    padding: [0, sidePadding, 0, sidePadding],
    // A label's bounds include its padding only when it has a background, and
    // hideOverlap compares those bounds.
    backgroundColor: "transparent",
    formatter: (minute: number, index: number) =>
      index === 0
        ? `{${MIN_AXIS_LABEL_RICH_KEY}|${formatLabel(minute)}}`
        : formatLabel(minute),
    rich: {
      [MIN_AXIS_LABEL_RICH_KEY]: { padding: [0, 0, 0, SPACE["200"] - sidePadding] },
    },
  };
}

// MKT-R14 treats a previous close of 0 as missing, so it gets no reference line or axis room.
export function getChartPreviousClose(prevClosePrice: number | null): number | null {
  return prevClosePrice === 0 ? null : prevClosePrice;
}

// Keeps a flat line or a lone point off the plot edges.
export function getMarketIndexAxisPadding(minPrice: number, maxPrice: number): number {
  return Math.max((maxPrice - minPrice) * 0.1, Math.abs(maxPrice) * 0.001, 0.01);
}

export function getMarketIndexMinPrice(
  data: [number, number | null][],
  prevClosePrice: number | null,
): number {
  return Math.min(
    ...data.flatMap(([, price]) => (price === null ? [] : [price])),
    ...(prevClosePrice === null ? [] : [prevClosePrice]),
  );
}

export function getMarketIndexMaxPrice(
  data: [number, number | null][],
  prevClosePrice: number | null,
): number {
  return Math.max(
    ...data.flatMap(([, price]) => (price === null ? [] : [price])),
    ...(prevClosePrice === null ? [] : [prevClosePrice]),
  );
}

export function splitMarketIndexDataIntoColoredSegments(
  data: [number, number | null][],
  prevClosePrice: number | null,
): IntradayTrendSegment[] {
  if (prevClosePrice === null) return [{ data, color: COLOR_WITHOUT_PREVIOUS_CLOSE }];
  return splitIntradayDataAtPreviousClose(data, prevClosePrice);
}

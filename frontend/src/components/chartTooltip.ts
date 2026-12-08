import type { LineSeriesOption } from "echarts";

import { COLORS } from "../styles/tokens";

export const NO_CHANGE_TEXT = "-- (--)";

// A line chart draws its lines and areas, then the axis pointer above them, then the
// dot on the pointed point above the pointer. Line series default to z 3.
const AXIS_POINTER_Z = 10;
const POINTED_DOT_Z = AXIS_POINTER_Z + 1;

// The dashed line a line chart draws at the point the user points to.
export const LINE_AXIS_POINTER = {
  type: "line" as const,
  z: AXIS_POINTER_Z,
  lineStyle: { color: COLORS.chartAxisPointer, width: 1 },
};

// The size of the dot a line chart draws on the point the user points to.
export function getPointedSymbolSize(isNarrowLayout: boolean): number {
  return isNarrowLayout ? 5 : 8;
}

/**
 * The invisible series that the tooltip follows and that draws a solid dot on the
 * point the user points to. The dot needs a series of its own: a series draws its
 * line, area and dots at one z, so a dot on the drawn line would sit under the axis
 * pointer. The series that draw the line set `tooltip: { show: false }`.
 *
 * Without `color`, each data item gives its own color in `itemStyle`.
 */
export function makePointedDotSeries(
  data: LineSeriesOption["data"],
  isNarrowLayout: boolean,
  color?: string,
): LineSeriesOption {
  return {
    type: "line",
    data,
    symbol: "circle",
    symbolSize: getPointedSymbolSize(isNarrowLayout),
    showSymbol: false,
    ...(color === undefined ? {} : { itemStyle: { color, borderColor: color } }),
    lineStyle: { opacity: 0 },
    silent: true,
    z: POINTED_DOT_Z,
    animation: false,
  };
}

export function makeTooltipTitle(text: string): string {
  return `<span style="font-weight:600;color:${COLORS.textPrimary};">${text}</span>`;
}

export function makeChangeTooltipLine(
  label: string,
  change: number | null,
  text: string,
): string {
  const color =
    change === null || change === 0
      ? COLORS.priceFlat
      : change > 0
        ? COLORS.priceUp
        : COLORS.priceDown;
  return `<span style="color:${color};">${label} ${text}</span>`;
}

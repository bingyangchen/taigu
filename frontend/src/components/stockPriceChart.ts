import { SPACE } from "../styles/tokens";

const PRICE_LABEL_COLUMN_WIDTH = 48;

// In the narrow layout the line's last point sits at the plot's right edge, so the
// price labels keep a gap from it.
export function makeStockPriceAxisLayout(isNarrowLayout: boolean): {
  gridRight: number;
  labelMargin: number;
} {
  const labelMargin = isNarrowLayout ? SPACE["100"] : 0;
  return { gridRight: PRICE_LABEL_COLUMN_WIDTH + labelMargin, labelMargin };
}

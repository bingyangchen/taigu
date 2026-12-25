export function formatNumber(value: number, maximumFractionDigits: number = 0): string {
  return value.toLocaleString("en-US", { maximumFractionDigits });
}

/**
 * Rounds an amount of money to whole dollars, half up. Rounding at 12 significant
 * digits first keeps binary error out: 1.005 × 100 is 100.49999…, which has to become
 * 101.
 */
export function roundAmount(amount: number): number {
  return Math.round(Number(amount.toPrecision(12)));
}

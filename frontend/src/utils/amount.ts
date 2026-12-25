/** The most decimals the record and plan editors take in a price (REC-R1). */
export const MAX_PRICE_DECIMALS = 4;

export const PRICE_UNITS_PER_DOLLAR = 10 ** MAX_PRICE_DECIMALS;

/**
 * Rounds an amount of money to whole dollars, half a dollar away from 0. The first
 * rounding, to a price's last decimal, takes off the binary error that adding up prices
 * leaves (docs/specs/architecture.md).
 */
export function roundAmount(amount: number): number {
  const units = Math.round(Math.abs(amount) * PRICE_UNITS_PER_DOLLAR);
  const dollars = Math.round(units / PRICE_UNITS_PER_DOLLAR);

  // -0 would show as "-0".
  return amount < 0 && dollars > 0 ? -dollars : dollars;
}

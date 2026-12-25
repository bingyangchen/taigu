/** The most decimals the record and plan editors take in a price (REC-R1). */
export const MAX_PRICE_DECIMALS = 4;

export const PRICE_UNITS_PER_DOLLAR = 10 ** MAX_PRICE_DECIMALS;

/**
 * Rounds an amount of money to whole dollars, half a dollar away from 0. Adding up
 * decimal prices leaves binary error, so the amount is rounded to a price's last decimal
 * first: 50 × (5.01 - 5) is 0.49999…, which has to become 1.
 */
export function roundAmount(amount: number): number {
  const units = Math.round(Math.abs(amount) * PRICE_UNITS_PER_DOLLAR);
  const dollars = Math.round(units / PRICE_UNITS_PER_DOLLAR);

  // -0 would show as "-0".
  return amount < 0 && dollars > 0 ? -dollars : dollars;
}

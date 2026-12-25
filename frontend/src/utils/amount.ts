/** The most decimals the record and plan editors take in a price (REC-R1). */
export const MAX_PRICE_DECIMALS = 4;

export const PRICE_UNITS_PER_DOLLAR = 10 ** MAX_PRICE_DECIMALS;

/**
 * Adds up amounts of money as whole units of a price's last decimal. Adding them as they
 * are builds up binary error, which can tip half a dollar to the wrong side when the sum
 * is rounded, or leave a hair of a sold-out holding.
 */
export function sumAmounts(amounts: number[]): number {
  return (
    amounts.reduce(
      (sum, amount) => sum + Math.round(amount * PRICE_UNITS_PER_DOLLAR),
      0,
    ) / PRICE_UNITS_PER_DOLLAR
  );
}

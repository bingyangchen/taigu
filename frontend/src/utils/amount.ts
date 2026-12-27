// The limit REC-R1 sets.
export const MAX_PRICE_DECIMALS = 4;

export const PRICE_UNITS_PER_DOLLAR = 10 ** MAX_PRICE_DECIMALS;

export function roundAmount(amount: number): number {
  // Rounding to a price's last decimal first takes off the binary error that adding up
  // prices leaves (docs/specs/architecture/frontend-data.md).
  const units = Math.round(Math.abs(amount) * PRICE_UNITS_PER_DOLLAR);
  const dollars = Math.round(units / PRICE_UNITS_PER_DOLLAR);

  // -0 would show as "-0".
  return amount < 0 && dollars > 0 ? -dollars : dollars;
}

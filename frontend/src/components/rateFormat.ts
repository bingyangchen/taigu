/**
 * A rate such as an annualized return, rounded to what its percentage shows with two decimals,
 * so a sign or a color taken from it agrees with the digits: a break-even XIRR of -2.4e-7 is 0.
 */
export function roundRate(rate: number): number {
  return Math.round(rate * 10_000) / 10_000;
}

/**
 * A rate as a percentage without the "%" sign: +8.50, -99.00, or 0.00.
 * The caller adds the "%" so it can style it apart from the digits.
 */
export function formatSignedRate(rate: number): string {
  const shownRate = roundRate(rate);
  return `${shownRate > 0 ? "+" : ""}${(shownRate * 100).toFixed(2)}`;
}

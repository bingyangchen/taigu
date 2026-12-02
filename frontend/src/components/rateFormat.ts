/**
 * A rate such as an annualized return as a percentage without the "%" sign: +8.50, -99.00, or 0.00.
 * The caller adds the "%" so it can style it apart from the digits.
 */
export function formatSignedRate(rate: number): string {
  return `${rate > 0 ? "+" : ""}${(rate * 100).toFixed(2)}`;
}

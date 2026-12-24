export function formatNumber(value: number, maximumFractionDigits: number = 0): string {
  return value.toLocaleString("en-US", { maximumFractionDigits });
}

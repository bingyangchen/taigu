function formatCompactMagnitude(magnitude: number): string {
  if (magnitude >= 1_000_000) return `${(magnitude / 1_000_000).toFixed(1)}M`;
  if (magnitude >= 10_000) return `${(magnitude / 1_000).toFixed(1)}K`;
  return magnitude.toLocaleString("zh-TW");
}

/**
 * An amount that may carry a sign, with the sign before the dollar sign: -$1,234,
 * or +$86.4K when signed and compact. "+" appears only when signed, as a gain or loss shows.
 * The dollar sign is plain text, so it takes the number's font, size, color, and weight.
 */
export function formatMoney(
  value: number,
  { signed = false, compact = false }: { signed?: boolean; compact?: boolean } = {},
): string {
  const sign = value < 0 ? "-" : signed && value > 0 ? "+" : "";
  const magnitude = Math.abs(value);
  const digits = compact
    ? formatCompactMagnitude(magnitude)
    : magnitude.toLocaleString("zh-TW");
  return `${sign}$${digits}`;
}

/** A chart's tick label without the dollar sign: 500, 30K, 1.2M, -30K. */
export function formatAxisTick(value: number): string {
  const magnitude = Math.abs(value);
  const text =
    magnitude >= 1_000_000
      ? `${(magnitude / 1_000_000).toFixed(1)}M`
      : magnitude >= 1_000
        ? `${Math.round(magnitude / 1_000)}K`
        : String(magnitude);
  return value < 0 ? `-${text}` : text;
}

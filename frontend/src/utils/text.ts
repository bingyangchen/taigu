import { formatNumber } from "./recordEditor";

/** Counts as "使用者能存多少資料" in docs/specs/architecture.md says. */
export function countCharacters(text: string): number {
  return Array.from(text).length;
}

/** What to show under a field whose text is too long, or null when it fits. */
export function getLengthProblem(
  fieldName: string,
  text: string,
  maxLength: number,
): string | null {
  const length = countCharacters(text);
  if (length <= maxLength) return null;
  return `${fieldName}不能超過 ${formatNumber(maxLength)} 個字，目前 ${formatNumber(length)} 個字`;
}

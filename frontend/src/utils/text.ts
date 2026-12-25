import { formatNumber } from "./number";

export function countCharacters(text: string): number {
  return Array.from(text).length;
}

export function getLengthProblem(
  fieldName: string,
  text: string,
  maxLength: number,
): string | null {
  const length = countCharacters(text);
  if (length <= maxLength) return null;
  return `${fieldName}不能超過 ${formatNumber(maxLength)} 個字，目前 ${formatNumber(length)} 個字`;
}

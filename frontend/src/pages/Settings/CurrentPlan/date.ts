import {
  getDaysInMonth,
  getTaiwanTime,
  parseDate,
  parseDateTime,
} from "../../../utils/date";

// Subscription periods are counted in Taiwan time (BILL-R14), so dates on the plan
// page are shown in Taiwan time whatever the device's time zone.

export function formatDate(value: string | null): string {
  if (!value) return "";
  return getTaiwanTime(parseDateTime(value)).date.replaceAll("-", "/");
}

/**
 * The end of the first period if the payment succeeded at `now`: a month or a year
 * later in Taiwan time, on the month's last day when it has no such day (BILL-R14).
 */
export function getFirstPeriodEndDate(interval: "month" | "year", now: Date): string {
  const { year, month, day } = parseDate(getTaiwanTime(now).date);
  const monthIndex = month - 1 + (interval === "year" ? 12 : 1);
  const endYear = year + Math.floor(monthIndex / 12);
  const endMonth = (monthIndex % 12) + 1;
  const endDay = Math.min(day, getDaysInMonth(endYear, endMonth));
  return [endYear, endMonth, endDay]
    .map((part) => String(part).padStart(2, "0"))
    .join("/");
}

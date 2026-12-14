import { getTaiwanTime, parseDateTime } from "../../utils/date";

// The API sends days as "YYYY-MM-DD" and months as "YYYY-MM" in Taiwan time, so they
// are formatted as text instead of through Date, which would apply the viewer's time
// zone.

export function formatDate(isoDate: string): string {
  return isoDate.split("-").join("/");
}

export function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-");
  return `${Number(month)}/${Number(day)}`;
}

export function formatMonth(isoMonth: string): string {
  return isoMonth.replace("-", "/");
}

export function formatShortMonth(isoMonth: string): string {
  return isoMonth.slice(2).replace("-", "/");
}

export function formatTaiwanDateTime(isoDateTime: string): string {
  const { date, hour, minute } = getTaiwanTime(parseDateTime(isoDateTime));
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${formatDate(date)} ${pad(hour)}:${pad(minute)}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString();
}

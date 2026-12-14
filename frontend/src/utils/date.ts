// Record dates are Taiwan calendar dates written as YYYY-MM-DD, and "today" is today
// in Taiwan (docs/specs/architecture.md). The day arithmetic below runs on UTC
// timestamps, which have no daylight saving time, so it gives the same result in every
// time zone.

const TAIWAN_TIME_ZONE = "Asia/Taipei";
const MILLISECONDS_PER_DAY = 86_400_000;

// Django writes an aware datetime with its offset, such as 2026-10-20T06:30:00Z.
const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;

const taiwanTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TAIWAN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"] as const;

/** The date (YYYY-MM-DD) and the time of day in Taiwan at `instant`. */
export function getTaiwanTime(instant: Date): {
  date: string;
  hour: number;
  minute: number;
  second: number;
} {
  const partTypeToValue = Object.fromEntries(
    taiwanTimeFormat.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return {
    date: `${partTypeToValue.year}-${partTypeToValue.month}-${partTypeToValue.day}`,
    hour: Number(partTypeToValue.hour),
    minute: Number(partTypeToValue.minute),
    second: Number(partTypeToValue.second),
  };
}

const padTwoDigits = (value: number): string => String(value).padStart(2, "0");

/** The date in Taiwan of a date-time with an offset, as 2026/11/26. */
export function formatTaiwanDate(isoDateTime: string): string {
  return getTaiwanTime(parseDateTime(isoDateTime)).date.replaceAll("-", "/");
}

/** The date and time in Taiwan of a date-time with an offset, as 2026/11/26 14:30. */
export function formatTaiwanDateTime(
  isoDateTime: string,
  { withSeconds = false }: { withSeconds?: boolean } = {},
): string {
  const { date, hour, minute, second } = getTaiwanTime(parseDateTime(isoDateTime));
  const time = (withSeconds ? [hour, minute, second] : [hour, minute])
    .map(padTwoDigits)
    .join(":");
  return `${date.replaceAll("-", "/")} ${time}`;
}

/** Today's date in Taiwan. */
export function getTodayDateString(): string {
  return getTaiwanTime(new Date()).date;
}

/**
 * The instant of a date-time that carries its offset. A date alone would be read as
 * UTC midnight, which is 08:00 in Taiwan and the day before west of UTC, so it throws.
 */
export function parseDateTime(isoDateTime: string): Date {
  if (!DATE_TIME_PATTERN.test(isoDateTime)) {
    throw new Error(`${isoDateTime} is not a date-time with an offset`);
  }
  return new Date(isoDateTime);
}

function getDayNumber(dateString: string): number {
  const { year, month, day } = parseDate(dateString);
  return Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY;
}

function getDateStringOfDayNumber(dayNumber: number): string {
  const date = new Date(dayNumber * MILLISECONDS_PER_DAY);
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

export function getYear(dateString: string): string {
  return dateString.slice(0, 4);
}

export function addDays(dateString: string, days: number): string {
  return getDateStringOfDayNumber(getDayNumber(dateString) + days);
}

export function getDaysBetween(fromDateString: string, toDateString: string): number {
  return getDayNumber(toDateString) - getDayNumber(fromDateString);
}

/** Every date from `start` to `end`, both included. */
export function getDateStringList(start: string, end: string): string[] {
  const result = [];
  // Weekends stay in: the market has opened on some Saturdays (PERF-R3).
  for (let day = getDayNumber(start); day <= getDayNumber(end); day++) {
    result.push(getDateStringOfDayNumber(day));
  }
  return result;
}

/** The number of days in `month` (1 to 12) of `year`. */
export function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The year, the month (1 to 12) and the day of a YYYY-MM-DD date. */
export function parseDate(dateString: string): {
  year: number;
  month: number;
  day: number;
} {
  const [year, month, day] = dateString.split("-").map(Number);
  return { year, month, day };
}

export function formatDateWithWeekday(dateString: string | null): string {
  if (!dateString || dateString === "0000-00-00") return "-";
  return `${dateString.replaceAll("-", "/")} (${getWeekdayName(dateString)})`;
}

function getWeekday(dateString: string): number {
  return new Date(getDayNumber(dateString) * MILLISECONDS_PER_DAY).getUTCDay();
}

export function getWeekdayName(dateString: string): string {
  return WEEKDAY_NAMES[getWeekday(dateString)];
}

export function isWeekend(dateString: string): boolean {
  const weekday = getWeekday(dateString);
  return weekday === 0 || weekday === 6;
}

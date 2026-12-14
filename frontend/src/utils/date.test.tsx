import { expect, test } from "vitest";

import {
  DEVICE_TIME_ZONES,
  setTaiwanTime,
  switchTimeZone,
  TAIWAN_TIMES_OF_DAY,
} from "../testing/timeZone";
import {
  addDays,
  formatDateWithWeekday,
  formatTaiwanDate,
  formatTaiwanDateTime,
  getDateStringList,
  getDaysBetween,
  getTaiwanTime,
  getTodayDateString,
  isWeekend,
  parseDateTime,
} from "./date";

test.each(
  DEVICE_TIME_ZONES.flatMap((timeZone) =>
    TAIWAN_TIMES_OF_DAY.map((time) => ({ timeZone, time })),
  ),
)("today is Taiwan's date in $timeZone at $time in Taiwan", ({ timeZone, time }) => {
  switchTimeZone(timeZone);
  setTaiwanTime(`2026-11-25T${time}`);

  expect(getTodayDateString()).toBe("2026-11-25");
});

test("the date turns over at midnight in Taiwan", () => {
  expect(getTaiwanTime(parseDateTime("2025-12-31T15:59:59Z")).date).toBe("2025-12-31");
  expect(getTaiwanTime(parseDateTime("2025-12-31T16:00:00Z"))).toEqual({
    date: "2026-01-01",
    hour: 0,
    minute: 0,
    second: 0,
  });
});

test.each(DEVICE_TIME_ZONES)("writes an instant in Taiwan time in %s", (timeZone) => {
  switchTimeZone(timeZone);
  const instant = "2025-12-31T16:05:09Z";

  expect(formatTaiwanDate(instant)).toBe("2026/01/01");
  expect(formatTaiwanDateTime(instant)).toBe("2026/01/01 00:05");
  expect(formatTaiwanDateTime(instant, { withSeconds: true })).toBe(
    "2026/01/01 00:05:09",
  );
});

test("a date alone is not read as an instant", () => {
  expect(() => parseDateTime("2026-10-20")).toThrow();
});

// Los Angeles moves its clocks on 2026-03-08 and 2026-11-01, where a day built from
// local midnights is 23 or 25 hours long.
test.each(DEVICE_TIME_ZONES)("counts calendar days in %s", (timeZone) => {
  switchTimeZone(timeZone);

  expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  expect(getDaysBetween("2026-10-31", "2026-11-02")).toBe(2);
  expect(getDateStringList("2026-10-31", "2026-11-02")).toEqual([
    "2026-10-31",
    "2026-11-01",
    "2026-11-02",
  ]);
  expect(formatDateWithWeekday("2026-11-01")).toBe("2026/11/01 (日)");
  expect(isWeekend("2026-10-31")).toBe(true);
  expect(isWeekend("2026-11-02")).toBe(false);
});

import { vi } from "vitest";

const TIME_ZONE_WEST_OF_UTC = "America/Los_Angeles";

/**
 * Runs the rest of the current test in a time zone west of UTC, where
 * `new Date("2026-01-01")` falls in 2025, so a test catches a date read through `Date`.
 */
export function switchToTimeZoneWestOfUtc(): void {
  switchTimeZone(TIME_ZONE_WEST_OF_UTC);
}

/**
 * Device time zones a date test runs in: Taiwan's own, and one west of Taiwan, where
 * the device's date is still the day before for part of Taiwan's day.
 */
export const DEVICE_TIME_ZONES = ["Asia/Taipei", TIME_ZONE_WEST_OF_UTC] as const;

/**
 * Times of day in Taiwan a date test runs at: before 08:00, when the UTC date is still
 * the day before, and after it.
 */
export const TAIWAN_TIMES_OF_DAY = ["00:30", "10:00"] as const;

/** Every device time zone at every time of day in Taiwan, for `test.each`. */
export const DEVICE_CLOCKS = DEVICE_TIME_ZONES.flatMap((timeZone) =>
  TAIWAN_TIMES_OF_DAY.map((time) => ({ timeZone, time })),
);

/** Runs the rest of the current test in the device time zone `timeZone`. */
export function switchTimeZone(timeZone: string): void {
  vi.stubEnv("TZ", timeZone);
}

/** Sets the clock to `dateTime`, a time in Taiwan such as 2026-11-24T00:30. */
export function setTaiwanTime(dateTime: string): void {
  vi.setSystemTime(new Date(`${dateTime}:00+08:00`));
}

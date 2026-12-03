import { onTestFinished, vi } from "vitest";

/**
 * Runs the rest of the current test in a time zone west of UTC, where
 * `new Date("2026-01-01")` falls in 2025, so a test catches a date read through `Date`.
 */
export function switchToTimeZoneWestOfUtc(): void {
  vi.stubEnv("TZ", "America/Los_Angeles");
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
}

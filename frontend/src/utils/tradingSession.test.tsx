/** @vitest-environment node */

import { expect, test } from "vitest";

import { getTaiwanYear } from "./tradingSession";

test("this year turns over at midnight in Taiwan", () => {
  expect(getTaiwanYear(new Date("2025-12-31T15:59:59Z"))).toBe(2025);
  expect(getTaiwanYear(new Date("2025-12-31T16:00:00Z"))).toBe(2026);
});

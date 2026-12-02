/** @vitest-environment node */

import { expect, test } from "vitest";

import { formatSignedRate } from "./rateFormat";

test.each([
  { rate: 0.085, expected: "+8.50" },
  { rate: 10, expected: "+1000.00" },
  { rate: -0.99, expected: "-99.00" },
  { rate: 0, expected: "0.00" },
  { rate: 0.0000001, expected: "0.00" },
  { rate: -0.00000024, expected: "0.00" },
])("writes a $rate rate as $expected, with + only on a gain", ({ rate, expected }) => {
  expect(formatSignedRate(rate)).toBe(expected);
});

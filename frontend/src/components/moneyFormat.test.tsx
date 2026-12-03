/** @vitest-environment node */

import { expect, test } from "vitest";

import { formatAxisTick, formatMoney } from "./moneyFormat";

test.each([
  { value: -200, options: {}, expected: "-$200" },
  { value: 200, options: {}, expected: "$200" },
  { value: 86_400, options: { signed: true }, expected: "+$86,400" },
  { value: -10_000, options: { signed: true }, expected: "-$10,000" },
  { value: 0, options: { signed: true }, expected: "$0" },
  { value: 86_400, options: { signed: true, compact: true }, expected: "+$86.4K" },
  { value: -10_000, options: { signed: true, compact: true }, expected: "-$10.0K" },
  { value: -9_999, options: { signed: true, compact: true }, expected: "-$9,999" },
  { value: -1_250_000, options: { signed: true, compact: true }, expected: "-$1.3M" },
  { value: 1_250_000, options: { compact: true }, expected: "$1.3M" },
])(
  "writes $value with $options as $expected, the sign before the dollar sign",
  ({ value, options, expected }) => {
    expect(formatMoney(value, options)).toBe(expected);
  },
);

test("writes a chart's ticks without the dollar sign: 500, 30K, 1.2M, -30K", () => {
  expect([0, 500, 30_000, 1_200_000, -30_000].map(formatAxisTick)).toEqual([
    "0",
    "500",
    "30K",
    "1.2M",
    "-30K",
  ]);
});

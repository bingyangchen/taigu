import { expect, test } from "vitest";

import { roundAmount } from "./amount";

test.each([
  ["a gain left a hair below half a dollar", 50 * (5.01 - 5), 1],
  ["a cost left a hair below half a dollar", 100 * 1.005, 101],
  ["exactly half a dollar lost", -1110.5, -1111],
  ["a loss a hair past half a dollar", -1110.5000000000002, -1111],
  ["a loss a hair short of half a dollar", -1110.4999999999998, -1111],
  ["less than half a dollar", 1.4999, 1],
  ["a loss of less than half a dollar", -0.4999, 0],
  ["the rest of a sold-out holding", 0.9 - 0.3 - 0.6, 0],
])("rounds %s", (_name, amount, rounded) => {
  expect(roundAmount(amount)).toBe(rounded);
});

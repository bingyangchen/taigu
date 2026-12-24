import { expect, test } from "vitest";

import { countCharacters, getLengthProblem } from "./text";

test.each([
  ["", 0],
  ["9 月退佣\n", 6],
  ["😀", 1],
  // A family emoji joins three people with two joiners.
  ["👨‍👩‍👧", 5],
])("counts %j as %i characters, as the backend does", (text, count) => {
  expect(countCharacters(text)).toBe(count);
});

test("names the field and both numbers when the text is too long", () => {
  expect(getLengthProblem("內容", "測".repeat(5000), 5000)).toBeNull();
  expect(getLengthProblem("內容", "測".repeat(12345), 5000)).toBe(
    "內容不能超過 5,000 個字，目前 12,345 個字",
  );
});

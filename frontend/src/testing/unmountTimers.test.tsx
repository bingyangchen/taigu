import { render } from "@testing-library/react";
import { useEffect } from "react";
import { expect, test } from "vitest";

let hasTimerRun = false;

function StartsTimerOnUnmount(): null {
  useEffect(
    () => () => {
      setTimeout(() => (hasTimerRun = true), 0);
    },
    [],
  );
  return null;
}

test("a test's page starts a timer while it unmounts", () => {
  render(<StartsTimerOnUnmount />);
  expect(hasTimerRun).toBe(false);
});

test("the timer runs before the next test", () => {
  expect(hasTimerRun).toBe(true);
});

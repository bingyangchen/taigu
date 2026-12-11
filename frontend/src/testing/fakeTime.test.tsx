import { render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";

import { advanceFakeTime } from "./fakeTime";

/** Shows how many seconds passed since it mounted. */
function SecondsCounter() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <p>{seconds} 秒</p>;
}

afterEach(() => {
  vi.useRealTimers();
});

test("moves the clock and renders what the timers change", async () => {
  vi.useFakeTimers();
  render(<SecondsCounter />);

  await advanceFakeTime(90_000);

  expect(screen.getByText("90 秒")).toBeInTheDocument();
});

// A thousand hours, one minute per step, cannot pass within 50 ms.
test.fails(
  "a test times out while advancing",
  async () => {
    vi.useFakeTimers();
    render(<SecondsCounter />);
    await advanceFakeTime(1000 * 60 * 60_000);
  },
  50,
);

// The advance above kept running after its test timed out, and its open `act` broke
// every later test of the file.
test("the next test renders as usual", async () => {
  vi.useFakeTimers();
  render(<SecondsCounter />);

  await advanceFakeTime(3000);

  expect(screen.getByText("3 秒")).toBeInTheDocument();
});

import { render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterAll, expect, test, vi } from "vitest";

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

test("moves the clock and renders what the timers change", async () => {
  vi.useFakeTimers();
  render(<SecondsCounter />);

  await advanceFakeTime(90_000);

  expect(screen.getByText("90 秒")).toBeInTheDocument();
});

let timedOutTestStartedAt = 0;

// The teardown waits for the advance to stop. An advance that ran on through its
// thousand hours would hold the teardown until its 10 s hook timeout.
afterAll(() => {
  expect(performance.now() - timedOutTestStartedAt).toBeLessThan(5000);
});

// A thousand hours, one minute per step, cannot pass within 50 ms.
test.fails(
  "an advance stops when its test times out",
  async () => {
    timedOutTestStartedAt = performance.now();
    vi.useFakeTimers();
    render(<SecondsCounter />);
    await advanceFakeTime(1000 * 60 * 60_000);
  },
  50,
);

test("the file's later tests are skipped after a timeout", () => {
  throw new Error("A test ran after an earlier test of its file timed out");
});

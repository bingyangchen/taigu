import { act } from "@testing-library/react";
import { TestRunner, vi } from "vitest";

const STEP_MILLISECONDS = 60_000;

let runningAdvance: Promise<void> = Promise.resolve();

/**
 * Moves the fake clock forward by `milliseconds`, running the timers that come due
 * and rendering what they change, one minute at a time.
 *
 * A test that times out keeps running after Vitest moves on, and an `act` it leaves
 * open into the next test breaks every later test of the file. So the advance stops
 * at the next minute once its test is aborted, and `setupTests.ts` waits for that
 * before the next test starts.
 */
export function advanceFakeTime(milliseconds: number): Promise<void> {
  const signal = TestRunner.getCurrentTest()?.context.signal;
  if (signal === undefined) throw new Error("advanceFakeTime runs only in a test");
  runningAdvance = (async () => {
    for (let left = milliseconds; ; left -= STEP_MILLISECONDS) {
      signal.throwIfAborted();
      await act(() => vi.advanceTimersByTimeAsync(Math.min(left, STEP_MILLISECONDS)));
      if (left <= STEP_MILLISECONDS) return;
    }
  })();
  return runningAdvance;
}

/** For `setupTests.ts`: waits until an advance that its test left running stops. */
export async function waitForFakeTimeToStop(): Promise<void> {
  await runningAdvance.catch(() => undefined);
}

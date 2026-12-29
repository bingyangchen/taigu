import "@testing-library/jest-dom/vitest";
// jsdom has no IndexedDB, which every browser Taigu supports has, so LocalDatabase
// runs on an in-memory one that each test file starts empty.
import "fake-indexeddb/auto";

import { cleanup, configure, getConfig } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { forgetRenderedChartOptions } from "./testing/chart";
import { waitForFakeTimeToStop } from "./testing/fakeTime";
import { refuseRequestsWithoutStub } from "./testing/fetch";
import { failOnWarnings } from "./testing/warnings";
import { installWebLocks } from "./testing/webLocks";

// A test that times out keeps running after Vitest moves on, and nothing can stop it:
// its next wait, click or clock advance would act on the next test's page. So once a
// test of a file times out, the file's later tests are skipped; the timeout already
// fails the run.
let hasTestTimedOut = false;

beforeEach((context) => {
  if (hasTestTimedOut) context.skip();
});

// Before the teardown below, since Vitest runs the hooks after a test in reverse order,
// so a warning printed while the page unmounts also fails the test.
failOnWarnings();

// The one teardown every test gets, in this order, so test files add none of their
// own. Testing Library cleans up on its own only when test globals are enabled.
afterEach(async (context) => {
  if (context.signal.aborted) hasTestTimedOut = true;
  await waitForFakeTimeToStop();
  vi.useRealTimers();
  cleanup();

  // Radix dialogs restore the focus in a `setTimeout(…, 0)` after they unmount, which
  // throws when it runs after the file's last test, once jsdom is gone.
  await new Promise((resolve) => setTimeout(resolve, 0));
});

// A whole-app test waits through the app's real startup: the login check, a dozen
// requests and IndexedDB, about half a second on an idle machine. With Testing
// Library's default of 1 s, a wait failed whenever other test runs shared the CPU,
// though the test would have ended within Vitest's 5 s. So a wait gives up just before
// the test would time out, still with the page in its error.
configure({ asyncUtilTimeout: 4000 });

declare global {
  // React's flag. Testing Library sets it only while an `act` runs, since test globals
  // are off.
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

// A workaround until Testing Library stops wrapping an event in an `act` of its own
// while another `act` renders. An event can fire then: a dialog that opens takes the
// focus from a field the test typed in, and user-event fires the field's `change`. The
// inner `act` drops the queue of the outer one, so React warns that every later update
// "was not wrapped in act(...)".
const { eventWrapper } = getConfig();
configure({
  eventWrapper: (dispatch) =>
    globalThis.IS_REACT_ACT_ENVIRONMENT ? dispatch() : eventWrapper(dispatch),
});

// While waiting for an element, Testing Library advances fake timers only through a
// global `jest`, so `findBy*` would wait forever under Vitest's fake timers.
Object.assign(globalThis, {
  jest: {
    advanceTimersByTime: (milliseconds: number) => vi.advanceTimersByTime(milliseconds),
  },
});

// jsdom does not implement scrolling: the search lists scroll the highlighted option
// into view, and pages scroll their content area or the window to the top. Nor does it
// play videos, of which the welcome page pauses those off screen, or draw on a canvas;
// without a canvas context, ECharts estimates text sizes. Test files that run in the
// node environment have no DOM.
if (typeof window !== "undefined") {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  window.scrollTo = vi.fn();
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLCanvasElement.prototype.getContext = () => null;
}

// jsdom has no IntersectionObserver or ResizeObserver, which every browser Taigu
// supports has. A test that needs the callback stubs its own.
class NoopObserver {
  public observe(): void {}
  public unobserve(): void {}
  public disconnect(): void {}
  public takeRecords(): [] {
    return [];
  }
}
if (typeof window !== "undefined") {
  Object.assign(window, {
    IntersectionObserver: NoopObserver,
    ResizeObserver: NoopObserver,
  });
}

installWebLocks();
refuseRequestsWithoutStub();

// A file that tests the chart component itself mocks the module with its own.
vi.mock("echarts-for-react/esm/core", () => import("./testing/chart"));
beforeEach(forgetRenderedChartOptions);

// In development and tests, Redux Toolkit checks the state after every action and warns
// when a check takes over 32 ms, which on a busy machine any check may.
vi.mock("@reduxjs/toolkit", async (importOriginal) => {
  const toolkit = await importOriginal<typeof import("@reduxjs/toolkit")>();
  return {
    ...toolkit,
    configureStore: (options: Parameters<typeof toolkit.configureStore>[0]) =>
      toolkit.configureStore({
        middleware: (getDefaultMiddleware) =>
          getDefaultMiddleware({
            immutableCheck: { warnAfter: Infinity },
            serializableCheck: { warnAfter: Infinity },
          }),
        ...options,
      }),
  };
});

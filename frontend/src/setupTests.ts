import "@testing-library/jest-dom/vitest";
// jsdom has no IndexedDB, which every browser Taigu supports has, so LocalDatabase
// runs on an in-memory one that each test file starts empty.
import "fake-indexeddb/auto";

import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { forgetRenderedChartOptions } from "./testing/chart";
import { waitForFakeTimeToStop } from "./testing/fakeTime";
import { refuseRequestsWithoutStub } from "./testing/fetch";
import { installWebLocks } from "./testing/webLocks";
import { installAppWorkers } from "./testing/worker";

// A test that times out keeps running after Vitest moves on, and nothing can stop it:
// its next wait, click or clock advance would act on the next test's page. So once a
// test of a file times out, the file's later tests are skipped; the timeout already
// fails the run.
let hasTestTimedOut = false;

beforeEach((context) => {
  if (hasTestTimedOut) context.skip();
});

// The one teardown every test gets, in this order, so test files add none of their
// own: wait for a clock advance left running, go back to real timers, then unmount
// what the test rendered (Testing Library cleans up on its own only when test globals
// are enabled).
afterEach(async (context) => {
  if (context.signal.aborted) hasTestTimedOut = true;
  await waitForFakeTimeToStop();
  vi.useRealTimers();
  cleanup();
});

// A whole-app test waits through the app's real startup: the login check, a dozen
// requests, IndexedDB and the workers, about half a second on an idle machine. With
// Testing Library's default of 1 s, a wait failed whenever other test runs shared the
// CPU, though the test would have ended within Vitest's 5 s. So a wait gives up just
// before the test would time out, still with the page in its error.
configure({ asyncUtilTimeout: 4000 });

// While waiting for an element, Testing Library advances fake timers only through a
// global `jest`, so `findBy*` would wait forever under Vitest's fake timers.
Object.assign(globalThis, {
  jest: {
    advanceTimersByTime: (milliseconds: number) => vi.advanceTimersByTime(milliseconds),
  },
});

// jsdom does not implement scrolling: the search lists scroll the highlighted option
// into view, and pages scroll their content area to the top. Test files that run in
// the node environment have no DOM.
if (typeof Element !== "undefined") {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
}

// jsdom has no IntersectionObserver or ResizeObserver, which every browser Taigu
// supports has. These observe nothing; a test that needs the callback stubs its own.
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
if (typeof window !== "undefined") installAppWorkers();
refuseRequestsWithoutStub();

// A file that tests the chart component itself mocks the module with its own.
vi.mock("echarts-for-react", () => import("./testing/chart"));
beforeEach(forgetRenderedChartOptions);

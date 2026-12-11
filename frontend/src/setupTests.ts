import "@testing-library/jest-dom/vitest";
// jsdom has no IndexedDB, which every browser Taigu supports has, so LocalDatabase
// runs on an in-memory one that each test file starts empty.
import "fake-indexeddb/auto";

import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import { forgetRenderedChartOptions } from "./testing/chart";
import { refuseRequestsWithoutStub } from "./testing/fetch";
import { installWebLocks } from "./testing/webLocks";

// Testing Library cleans up on its own only when test globals are enabled.
afterEach(cleanup);

// While waiting for an element, Testing Library advances fake timers only through a
// global `jest`, so `findBy*` would wait forever under Vitest's fake timers.
Object.assign(globalThis, {
  jest: {
    advanceTimersByTime: (milliseconds: number) => vi.advanceTimersByTime(milliseconds),
  },
});

// jsdom does not implement scrolling, and the search lists scroll the highlighted
// option into view. Test files that run in the node environment have no DOM.
if (typeof Element !== "undefined") Element.prototype.scrollIntoView = vi.fn();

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
refuseRequestsWithoutStub();

// A file that tests the chart component itself mocks the module with its own.
vi.mock("echarts-for-react", () => import("./testing/chart"));
beforeEach(forgetRenderedChartOptions);

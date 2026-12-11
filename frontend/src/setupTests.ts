import "@testing-library/jest-dom/vitest";
// jsdom has no IndexedDB, which every browser Taigu supports has, so LocalDatabase
// runs on an in-memory one that each test file starts empty.
import "fake-indexeddb/auto";

import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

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

installWebLocks();

// Tests have no backend, so a request that no `stubFetch` answers fails at once
// instead of reaching the network. Importing the app's router sends one: the router
// starts as it does on the app's load, and the login check reads the account.
globalThis.fetch = async (input) => {
  throw new Error(`Tests have no backend; answer ${String(input)} with stubFetch`);
};

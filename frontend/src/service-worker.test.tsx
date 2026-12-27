// Runs the app's service worker as the build ships it (see `runServiceWorker`). A real
// browser could not hold a response back on cue. A file of its own, since
// `runServiceWorker` loads the app's modules anew.
import { beforeEach, expect, test, vi } from "vitest";

import {
  runServiceWorker,
  type ServiceWorkerStandIn,
} from "./testing/serviceWorkerScope";

const API_URL = `${window.location.origin}/api/cash-dividends`;
const USED_CACHE_NAMES = ["workbox-precache-v2", "images", "fonts"];

// The API cache of the workers before plan 0026, the precache of an older Workbox, and
// a cache that a later version may stop using.
const UNUSED_CACHE_NAMES = ["api-cache-v2", "workbox-precache-v1", "renamed"];

let worker: ServiceWorkerStandIn;

beforeEach(async () => {
  worker = await runServiceWorker();
});

async function leaveCaches(): Promise<void> {
  for (const name of [...USED_CACHE_NAMES, ...UNUSED_CACHE_NAMES]) {
    await (
      await worker.cacheStorage.open(name)
    ).put(API_URL, Response.json({ data: "account A" }));
  }
}

async function expectOnlyUsedCaches(): Promise<void> {
  expect((await worker.cacheStorage.keys()).sort()).toEqual(USED_CACHE_NAMES.sort());
}

test("[ACCT-R17.1, ACCT-R17.2] leaves API requests to the network and keeps no response", async () => {
  const request = worker.requestFromPage(API_URL);
  await worker.settle(request);

  expect(request.response).toBeNull();
  expect(await worker.cacheStorage.match(API_URL)).toBeUndefined();
});

test("[ACCT-R17.1, ACCT-R17.2] deletes the caches it does not use and sends the other tabs to the login page", async () => {
  const pageOfLogout = { id: "page", navigate: vi.fn() };
  const otherTab = { id: "other", navigate: vi.fn() };
  worker.setClients([pageOfLogout, otherTab]);
  await leaveCaches();

  const { event, port } = worker.messageFromPage(
    { type: "CLEAR_ACCOUNT_DATA" },
    pageOfLogout,
  );
  await worker.settle(event);

  expect(otherTab.navigate).toHaveBeenCalledWith("/login");
  expect(pageOfLogout.navigate).not.toHaveBeenCalled();
  await expectOnlyUsedCaches();
  expect(port.postMessage).toHaveBeenCalledWith("cleared");
});

test("[ACCT-R17.1] deletes the caches it does not use when it takes over", async () => {
  await leaveCaches();

  await worker.settle(worker.activate());

  await expectOnlyUsedCaches();
});

test("tells an older frontend that it keeps no account's responses", async () => {
  const { event, port } = worker.messageFromPage({ type: "CHECK_ACCOUNT_CACHE" });
  await worker.settle(event);

  expect(port.postMessage).toHaveBeenCalledWith("isolated");
});

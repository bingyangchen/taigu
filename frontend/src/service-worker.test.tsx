// Runs the app's service worker as the build ships it (see `runServiceWorker`). A real
// browser could not hold a response back on cue. A file of its own, since
// `runServiceWorker` loads the app's modules anew.
import { beforeEach, expect, test, vi } from "vitest";

import {
  runServiceWorker,
  type ServiceWorkerStandIn,
} from "./testing/serviceWorkerScope";
import { OLD_API_CACHE_NAMES } from "./utils/cache";

const API_URL = `${window.location.origin}/api/cash-dividends`;

let worker: ServiceWorkerStandIn;

beforeEach(async () => {
  worker = await runServiceWorker();
});

/** What a worker from before plan 0026 left in the browser for account A. */
async function leaveOldApiCaches(): Promise<void> {
  for (const name of OLD_API_CACHE_NAMES) {
    await (
      await worker.cacheStorage.open(name)
    ).put(API_URL, Response.json({ data: "account A" }));
  }
}

async function expectNoOldApiCache(): Promise<void> {
  for (const name of OLD_API_CACHE_NAMES) {
    expect(await worker.cacheStorage.has(name)).toBe(false);
  }
}

test("[ACCT-R17.1, ACCT-R17.2] leaves API requests to the network and keeps no response", async () => {
  const request = worker.requestFromPage(API_URL);
  await worker.settle(request);

  expect(request.response).toBeNull();
  expect(await worker.cacheStorage.match(API_URL)).toBeUndefined();
});

test("[ACCT-R17.1, ACCT-R17.2] deletes older workers' API caches and sends the other tabs to the login page", async () => {
  const pageOfLogout = { id: "page", navigate: vi.fn() };
  const otherTab = { id: "other", navigate: vi.fn() };
  worker.setClients([pageOfLogout, otherTab]);
  await leaveOldApiCaches();

  const { event, port } = worker.messageFromPage(
    { type: "CLEAR_ACCOUNT_DATA" },
    pageOfLogout,
  );
  await worker.settle(event);

  expect(otherTab.navigate).toHaveBeenCalledWith("/login");
  expect(pageOfLogout.navigate).not.toHaveBeenCalled();
  await expectNoOldApiCache();
  expect(port.postMessage).toHaveBeenCalledWith("cleared");
});

test("[ACCT-R17.1] deletes older workers' API caches when it takes over", async () => {
  await leaveOldApiCaches();

  await worker.settle(worker.activate());

  await expectNoOldApiCache();
});

// A frontend from before plan 0026 asks this before every request, and stops when no
// answer comes.
test("tells an older frontend that it keeps no account's responses", async () => {
  const { event, port } = worker.messageFromPage({ type: "CHECK_ACCOUNT_CACHE" });
  await worker.settle(event);

  expect(port.postMessage).toHaveBeenCalledWith("isolated");
});

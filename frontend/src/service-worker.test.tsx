// Runs the app's service worker as the build ships it (see `runServiceWorker`). A real
// browser could not hold a response back on cue. A file of its own, since
// `runServiceWorker` loads the app's modules anew.
import { beforeEach, expect, test, vi } from "vitest";

import {
  runServiceWorker,
  type ServiceWorkerStandIn,
} from "./testing/serviceWorkerScope";
import { API_CACHE_NAME, LEGACY_API_CACHE_NAMES } from "./utils/cache";

const API_URL = `${window.location.origin}/api/cash-dividends`;

let worker: ServiceWorkerStandIn;

beforeEach(async () => {
  worker = await runServiceWorker();
});

/** Sends the page's message that its account data is being cleared. */
function clearAccountData(
  source?: Parameters<ServiceWorkerStandIn["messageFromPage"]>[1],
): ReturnType<ServiceWorkerStandIn["messageFromPage"]> {
  return worker.messageFromPage({ type: "CLEAR_ACCOUNT_DATA" }, source);
}

test("keeps an API response so it can answer when the network fails", async () => {
  const request = worker.requestFromPage(API_URL);
  await worker.answerNetwork(Response.json({ data: "account A" }));
  expect(await (await request.response)?.json()).toEqual({ data: "account A" });
  await worker.settle(request);

  expect(
    await worker.cacheStorage.match(API_URL, { cacheName: API_CACHE_NAME }),
  ).toBeDefined();

  const retry = worker.requestFromPage(API_URL);
  await worker.answerNetwork("network-error");
  expect(await (await retry.response)?.json()).toEqual({ data: "account A" });
});

test("[ACCT-R17.1, ACCT-R17.2] keeps no API response that arrives after the account data is cleared", async () => {
  const request = worker.requestFromPage(API_URL);

  await worker.settle(clearAccountData().event);
  await worker.answerNetwork(Response.json({ data: "account A" }));
  await request.response;
  await worker.settle(request);

  expect(
    await worker.cacheStorage.match(API_URL, { cacheName: API_CACHE_NAME }),
  ).toBeUndefined();
});

test("[ACCT-R17.1, ACCT-R17.2] clears the API cache and sends the other tabs to the login page", async () => {
  const pageOfLogout = { id: "page", navigate: vi.fn() };
  const otherTab = { id: "other", navigate: vi.fn() };
  worker.setClients([pageOfLogout, otherTab]);
  const request = worker.requestFromPage(API_URL);
  await worker.answerNetwork(Response.json({ data: "account A" }));
  await worker.settle(request);

  const { event, port } = clearAccountData(pageOfLogout);
  await worker.settle(event);

  expect(otherTab.navigate).toHaveBeenCalledWith("/login");
  expect(pageOfLogout.navigate).not.toHaveBeenCalled();
  expect(await worker.cacheStorage.has(API_CACHE_NAME)).toBe(false);
  expect(port.postMessage).toHaveBeenCalledWith("cleared");
});

test("[ACCT-R17.1] deletes older workers' API caches when it takes over, and never reads them", async () => {
  for (const name of LEGACY_API_CACHE_NAMES) {
    // An older worker wrote this after the account data was cleared.
    await (
      await worker.cacheStorage.open(name)
    ).put(API_URL, Response.json({ data: "A" }));
  }
  const request = worker.requestFromPage(API_URL);
  await worker.answerNetwork("network-error");
  await expect(request.response).rejects.toThrow();
  await worker.settle(request);

  await worker.settle(worker.activate());

  for (const name of LEGACY_API_CACHE_NAMES) {
    expect(await worker.cacheStorage.has(name)).toBe(false);
  }
});

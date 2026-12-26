import { expect, test, vi } from "vitest";

import { OLD_API_CACHE_NAMES } from "../utils/cache";
import { runServiceWorker } from "./serviceWorkerScope";

const API_URL = `${window.location.origin}/api/cash-dividends`;
const FONT_URL = `${window.location.origin}/assets/font-1a2b3c.woff2`;

test("runs the app's worker: it answers a page's request and keeps the response", async () => {
  const worker = await runServiceWorker();

  const request = worker.requestFromPage(FONT_URL);
  await worker.answerNetwork(new Response("font"));
  expect(await (await request.response)?.text()).toBe("font");
  await worker.settle(request);

  const cached = await worker.cacheStorage.match(FONT_URL, { cacheName: "fonts" });
  expect(await cached?.text()).toBe("font");
});

test("passes a page's message to the worker with the open tabs and a reply port", async () => {
  const worker = await runServiceWorker();
  const otherTab = { id: "other", navigate: vi.fn() };
  worker.setClients([{ id: "page", navigate: vi.fn() }, otherTab]);
  const [oldApiCacheName] = OLD_API_CACHE_NAMES;
  await (
    await worker.cacheStorage.open(oldApiCacheName)
  ).put(API_URL, Response.json({}));

  const { event, port } = worker.messageFromPage({ type: "CLEAR_ACCOUNT_DATA" });
  await worker.settle(event);

  expect(otherTab.navigate).toHaveBeenCalledWith("/login");
  expect(port.postMessage).toHaveBeenCalledWith("cleared");
  expect(await worker.cacheStorage.keys()).toEqual([]);
});

test("a test leaves the worker's scope in place", async () => {
  await runServiceWorker();
  expect(import.meta.env.NODE_ENV).toBe("production");
});

// Left in place, the stand-in `self`, `caches` and `fetch` would run every later test
// of the file in a worker scope.
test("the next test runs in the page again", () => {
  expect(self).toBe(window);
  expect("caches" in globalThis).toBe(false);
  expect(vi.isMockFunction(globalThis.fetch)).toBe(false);
  expect(import.meta.env.NODE_ENV).toBe("test");
});

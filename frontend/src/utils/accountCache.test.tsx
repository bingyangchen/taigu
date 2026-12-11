import { beforeEach, expect, onTestFinished, test, vi } from "vitest";

import { store } from "../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { advanceFakeTime } from "../testing/fakeTime";
import { type FetchStub, stubFetch } from "../testing/fetch";
import { ACCOUNT_CACHE_ERROR_NAME } from "./accountCache";
import Api from "./api";
import { ACCOUNT_DATA_CLEARED } from "./session";

let backend: FetchStub;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "cash-dividends", { body: [] });
  backend.on("post", "favorites", {});
  Api.connectStore(store.dispatch);
  // Starts each test without the toasts of the one before.
  store.dispatch({ type: ACCOUNT_DATA_CLEARED });
});

/**
 * Puts the page under a service worker. `isolationReply` is what the worker answers
 * when the page asks whether it keeps each account's cached responses apart, as
 * workers from `api-cache-v2` on do; `null` stands for an older worker, which does
 * not answer.
 */
function controlPageBy(isolationReply: string | null): void {
  const worker = {
    postMessage: (_message: unknown, [port]: MessagePort[]) => {
      if (isolationReply !== null) port.postMessage(isolationReply);
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { controller: worker },
  });
  onTestFinished(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });
}

test("reads through a service worker that keeps accounts' caches apart", async () => {
  controlPageBy("isolated");

  expect(await Api.sendRequest("cash-dividends", "get")).toEqual([]);
});

// architecture.md「Service Worker 的帳號資料隔離」: a page asks its worker whether it keeps
// each account's cached responses apart before any request, and refuses to read or
// write when the worker does not say so in 2 seconds.
test.each([
  ["get", "cash-dividends", undefined],
  ["post", "favorites", JSON.stringify({ sid: "2330" })],
] as const)(
  "refuses to %s %s under a service worker that does not keep accounts' caches apart",
  async (method, endpoint, body) => {
    controlPageBy(null);

    const request = Api.sendRequest(endpoint, method, body);
    const failure = expect(request).rejects.toMatchObject({
      name: ACCOUNT_CACHE_ERROR_NAME,
    });
    await advanceFakeTime(2000);
    await failure;

    expect(backend.requestsTo(method, endpoint)).toEqual([]);
    expect(store.getState().toast.toasts).toMatchObject([
      { type: "error", text: "無法完成操作，請重新整理後再試一次。" },
    ]);
  },
);

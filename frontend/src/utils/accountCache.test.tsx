import { beforeEach, expect, onTestFinished, test, vi } from "vitest";

import { store } from "../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { advanceFakeTime } from "../testing/fakeTime";
import { type FetchStub, stubFetch } from "../testing/fetch";
import { ACCOUNT_CACHE_ERROR_NAME } from "./accountCache";
import Api from "./api";

let backend: FetchStub;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "cash-dividends", { body: [] });
  Api.connectStore(store.dispatch);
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

test("[ACCT-R17.1] reads and writes nothing under an older service worker until the page reloads", async () => {
  controlPageBy(null);

  const read = Api.sendRequest("cash-dividends", "get");
  const failure = expect(read).rejects.toMatchObject({
    name: ACCOUNT_CACHE_ERROR_NAME,
  });
  await advanceFakeTime(2000);
  await failure;

  expect(backend.requestsTo("get", "cash-dividends")).toEqual([]);
  expect(store.getState().toast.toasts).toMatchObject([
    { type: "error", text: "無法完成操作，請重新整理後再試一次。" },
  ]);
});

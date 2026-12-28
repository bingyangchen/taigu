import { beforeEach, expect, onTestFinished, test, vi } from "vitest";

import { store } from "../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { resetAppStateWhenTestEnds } from "../testing/appEnvironment";
import { advanceFakeTime } from "../testing/fakeTime";
import { type FetchStub, stubFetch } from "../testing/fetch";
import { answerLogout } from "../testing/logout";
import Api from "./api";
import { SERVICE_WORKER_REPLY_ERROR_NAME } from "./serviceWorkerAccountData";

let backend: FetchStub;

beforeEach(() => {
  resetAppStateWhenTestEnds();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  answerLogout(backend);
  backend.on("get", "cash-dividends", { body: [] });
  Api.connectStore(store.dispatch);
});

/**
 * Has a stand-in worker control the page. It answers `CLEAR_ACCOUNT_DATA` with
 * `clearReply`; `null` stands for a worker from before 2026-10-26, which does not
 * answer. Returns the messages the page sends it.
 */
function controlPageBy(clearReply: string | null): unknown[] {
  const messages: unknown[] = [];
  const worker = {
    postMessage: (message: { type: string }, [port]: MessagePort[]) => {
      messages.push(message);
      if (message.type === "CLEAR_ACCOUNT_DATA" && clearReply !== null) {
        port.postMessage(clearReply);
      }
    },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { controller: worker },
  });
  onTestFinished(() => {
    delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  });
  return messages;
}

test("sends a request without asking the service worker first", async () => {
  const messages = controlPageBy(null);

  expect(await Api.sendRequest("cash-dividends", "get")).toEqual([]);
  expect(messages).toEqual([]);
});

test("stops and asks for a reload when the service worker does not confirm the cleanup", async () => {
  controlPageBy(null);

  const logout = Api.sendRequest("account/logout", "post", new URLSearchParams(), {
    isUserAction: true,
  });
  const failure = expect(logout).rejects.toMatchObject({
    name: SERVICE_WORKER_REPLY_ERROR_NAME,
  });
  await advanceFakeTime(2000);
  await failure;

  expect(store.getState().toast.toasts).toMatchObject([
    { type: "error", text: "無法完成操作，請重新整理後再試一次。" },
  ]);
});

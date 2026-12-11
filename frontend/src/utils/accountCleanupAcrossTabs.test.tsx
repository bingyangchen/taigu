// These tests have a file of their own: each loads a second copy of the app's modules
// with `vi.resetModules()` to stand for a second tab, and `Api` keeps the store and
// session state in static fields. Vitest runs each file in its own module graph, so
// neither copy reaches another test file. The two tabs share `localStorage`,
// IndexedDB and the Web Locks stand-in, as two tabs of one browser do.
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";

import { store } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import { stubLoginState, TEST_ACCOUNT } from "../testing/account";
import { type FetchStub, type StubbedResponse, stubFetch } from "../testing/fetch";
import { answerLogout } from "../testing/logout";
import type { TradeRecord, TradeRecordSyncResponse } from "../types";
import Api from "./api";
import { API_CACHE_NAME, LEGACY_API_CACHE_NAMES } from "./cache";
import Nav from "./nav";
import {
  acceptCurrentSession,
  SESSION_CLEANUP_KEY,
  SESSION_VERSION_KEY,
} from "./session";

const RECORD_OF_A: TradeRecord = {
  id: 1,
  deal_time: "2026-11-02",
  sid: "2330",
  company_name: "台積電",
  deal_price: 600,
  deal_quantity: 1000,
  handling_fee: 855,
};

let backend: FetchStub;

beforeEach(() => {
  backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  answerLogout(backend);
  Api.connectStore(store.dispatch);
  vi.spyOn(Nav, "goToWelcomePage").mockImplementation(() => {});
});

afterEach(async () => {
  localStorage.clear();
  acceptCurrentSession();
  await LocalDatabase.clearAll();
});

/** Opens a second tab: a new copy of the app's modules on the same browser. */
async function openOtherTab() {
  vi.resetModules();
  const { store: otherStore } = await import("../redux/store");
  const { default: otherApi } = await import("./api");
  const { default: otherNav } = await import("./nav");
  const { fetchAllTradeRecords } = await import("../redux/slices/TradeRecordSlice");
  otherApi.connectStore(otherStore.dispatch);
  vi.spyOn(otherNav, "goToWelcomePage").mockImplementation(() => {});
  return { otherStore, otherApi, fetchAllTradeRecords };
}

/** Makes the backend hold its answer to `get endpoint` until the test sends it. */
function holdAnswer(endpoint: string): (response: StubbedResponse) => void {
  let answer: ((response: StubbedResponse) => void) | null = null;
  backend.on("get", endpoint, () => new Promise((resolve) => (answer = resolve)));
  return (response) => {
    if (answer === null) throw new Error(`No request to ${endpoint} is waiting`);
    answer(response);
  };
}

/** Ends account A's login in this tab, as ACCT-R7 (logout) or ACCT-R5 does. */
const END_LOGIN = {
  logout: async () => {
    await Api.sendRequest("account/logout", "post", new URLSearchParams());
  },
  expiry: async () => {
    // The login has expired: the refresh token is rejected too.
    stubLoginState(backend, null);
    backend.on("get", "favorites", { status: 401 });
    await expect(Api.sendRequest("favorites", "get")).rejects.toThrow();
  },
};

test.each([
  [
    "[ACCT-R17.1] writes no data of account A from another tab's late answer after the logout",
    END_LOGIN.logout,
  ],
  [
    "[ACCT-R17.2] writes no data of account A from another tab's late answer after the login ends",
    END_LOGIN.expiry,
  ],
])("%s", async (_title, endLogin) => {
  const tab = await openOtherTab();
  const answerTradeRecords = holdAnswer("trade-records");
  const sync = tab.otherStore.dispatch(tab.fetchAllTradeRecords(TEST_ACCOUNT.id));
  await vi.waitFor(() =>
    expect(backend.requestsTo("get", "trade-records")).toHaveLength(1),
  );

  await endLogin();
  const syncResponse: TradeRecordSyncResponse = {
    is_full_snapshot: true,
    last_revision: 1,
    updates: [RECORD_OF_A],
    deletes: [],
  };
  answerTradeRecords({ body: syncResponse });
  const result = await sync;

  expect(result.meta.requestStatus).toBe("rejected");
  expect(await LocalDatabase.getTradeRecords()).toEqual([]);
  expect(await LocalDatabase.hasAccountData()).toBe(false);
  expect(tab.otherStore.getState().tradeRecord.tradeRecords).toEqual([]);
});

test("[ACCT-R17.1] lets a tab opened during the logout's cleanup wait for it without starting another", async () => {
  // Cache Storage holds the cleanup until the test lets it go on, and counts the caches
  // each cleanup deletes.
  let releaseCacheCleanup = (): void => {};
  const cacheCleanup = new Promise<void>((resolve) => (releaseCacheCleanup = resolve));
  const deletedCaches: string[] = [];
  vi.stubGlobal("caches", {
    delete: async (name: string) => {
      deletedCaches.push(name);
      await cacheCleanup;
      return true;
    },
  });
  await LocalDatabase.prepareForAccount(TEST_ACCOUNT.id);
  await LocalDatabase.applyTradeRecordSyncResponse({
    is_full_snapshot: true,
    last_revision: 1,
    updates: [RECORD_OF_A],
    deletes: [],
  });
  window.history.pushState(null, "", "/settings");
  const lockRequest = vi.spyOn(navigator.locks, "request");
  onTestFinished(() => lockRequest.mockRestore());
  const cleanupLockRequests = (): number =>
    lockRequest.mock.calls.filter(([name]) => name === "taigu-account-data-cleanup")
      .length;

  const logout = Api.sendRequest("account/logout", "post", new URLSearchParams());
  await vi.waitFor(() =>
    expect(localStorage.getItem(SESSION_CLEANUP_KEY)).not.toBeNull(),
  );
  const versionOfCleanup = localStorage.getItem(SESSION_VERSION_KEY);

  // The other tab reloads on the login page, as the change of session sends it there,
  // and reads the account while this tab is still clearing.
  window.history.pushState(null, "", "/login");
  let wasCleanupDoneWhenAsked: boolean | null = null;
  backend.on("get", "account/me", async () => {
    wasCleanupDoneWhenAsked =
      localStorage.getItem(SESSION_CLEANUP_KEY) === null &&
      (await LocalDatabase.getTradeRecords()).length === 0;
    return { status: 401 };
  });
  const tab = await openOtherTab();
  const read = tab.otherApi.sendRequest("account/me", "get");

  // The other tab waits for the logout's cleanup to let go of the account data before
  // it asks for the account.
  await vi.waitFor(() => expect(cleanupLockRequests()).toBe(2));
  expect(backend.requestsTo("get", "account/me")).toEqual([]);
  releaseCacheCleanup();
  await logout;
  await read;

  expect(wasCleanupDoneWhenAsked).toBe(true);
  // One cleanup deletes each API cache once.
  expect(deletedCaches).toEqual([API_CACHE_NAME, ...LEGACY_API_CACHE_NAMES]);
  // A second cleanup would change the version again, which reloads the other tabs.
  expect(localStorage.getItem(SESSION_VERSION_KEY)).toBe(versionOfCleanup);
  expect(localStorage.getItem(SESSION_CLEANUP_KEY)).toBeNull();
  expect(await LocalDatabase.getTradeRecords()).toEqual([]);
});

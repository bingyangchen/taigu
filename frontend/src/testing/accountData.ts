import { expect, onTestFinished } from "vitest";

import { fakeAddToFavorites } from "../redux/slices/MemoSlice";
import type { store as appStore } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import type { TradeRecord } from "../types";
import { API_CACHE_NAME, LEGACY_API_CACHE_NAMES } from "../utils/cache";
import { TEST_ACCOUNT } from "./account";

type AppStore = typeof appStore;

const RECENT_STOCKS_KEY = "stock_search_lru_cache";
const RETURN_URL_KEY = "pathAndQueryString";
const API_CACHE_NAMES = [API_CACHE_NAME, ...LEGACY_API_CACHE_NAMES];

/** The return URL that the account's tab remembered before its data was cleared. */
export const LEFT_RETURN_URL = "/plans";

/** A trade record of the account that leaves its data behind. */
export const LEFT_TRADE_RECORD: TradeRecord = {
  id: 1,
  deal_time: "2026-01-05",
  sid: "2330",
  company_name: "台積電",
  deal_price: 600,
  deal_quantity: 1000,
  handling_fee: 855,
};

/**
 * Gives jsdom the Cache Storage that the service worker keeps the API responses in,
 * holding a cache of each name the page clears, and returns the names it still holds.
 * Removed when the test ends.
 */
function stubCacheStorage(): Set<string> {
  const cacheNames = new Set(API_CACHE_NAMES);
  Object.defineProperty(window, "caches", {
    configurable: true,
    value: {
      delete: async (name: string) => cacheNames.delete(name),
      has: async (name: string) => cacheNames.has(name),
      keys: async () => [...cacheNames],
    },
  });
  onTestFinished(() => {
    delete (window as { caches?: unknown }).caches;
  });
  return cacheNames;
}

/**
 * Leaves in the browser the account data that ACCT-R17 lists, where the app keeps it:
 * the trade records and their sync progress in IndexedDB, a favorite in the store,
 * the API responses in Cache Storage, the recently opened stocks and the account ID
 * in `localStorage`, and `LEFT_RETURN_URL` in `sessionStorage`. Returns the cache names the
 * stubbed Cache Storage still holds.
 */
export async function leaveAccountData(store: AppStore): Promise<Set<string>> {
  await LocalDatabase.prepareForAccount(TEST_ACCOUNT.id);
  await LocalDatabase.applyTradeRecordSyncResponse({
    last_revision: 3,
    updates: [LEFT_TRADE_RECORD],
    deletes: [],
    is_full_snapshot: true,
  });
  store.dispatch(fakeAddToFavorites("2330"));

  // What `account/me` leaves, which tells the login page that a login ended here.
  localStorage.setItem("accountId", TEST_ACCOUNT.id);
  localStorage.setItem(RECENT_STOCKS_KEY, JSON.stringify(["2330"]));
  sessionStorage.setItem(
    RETURN_URL_KEY,
    JSON.stringify({ path: LEFT_RETURN_URL, savedAt: Date.now() }),
  );
  return stubCacheStorage();
}

/**
 * Checks that none of the data `leaveAccountData` left is still in the browser.
 * `store` is the store of the page as it is now, such as the one `reloadApp` returns.
 * Pass `keptReturnUrl` when the login ended and the page remembered the URL it opened
 * (ACCT-R5).
 */
export async function expectAccountDataCleared(
  store: AppStore,
  cacheNames: Set<string>,
  { keptReturnUrl }: { keptReturnUrl?: string } = {},
): Promise<void> {
  expect(await LocalDatabase.getTradeRecords()).toEqual([]);
  expect(await LocalDatabase.getTradeRecordsLastRevision()).toBe(0);
  expect(await LocalDatabase.hasAccountData()).toBe(false);
  expect(store.getState().memo.favorites).toEqual([]);
  expect(cacheNames).toEqual(new Set());
  expect(localStorage.getItem(RECENT_STOCKS_KEY)).toBeNull();
  const returnUrl = sessionStorage.getItem(RETURN_URL_KEY);
  if (keptReturnUrl === undefined) expect(returnUrl).toBeNull();
  else expect(JSON.parse(returnUrl ?? "null")?.path).toBe(keptReturnUrl);
}

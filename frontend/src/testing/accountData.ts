import { expect } from "vitest";

import { fakeAddToFavorites } from "../redux/slices/MemoSlice";
import type { store as appStore } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import type { TradeRecord } from "../types";
import { consumeReturnUrl, rememberReturnUrl } from "../utils/returnUrl";
import { SESSION_CLEANUP_KEY } from "../utils/session";
import { TEST_ACCOUNT } from "./account";

type AppStore = typeof appStore;

// The search page keeps this key private. A test in `loginFlow.test.tsx` shows that
// the search page lists what `leaveAccountData` leaves here, so the key is the one the
// page reads.
const RECENT_STOCKS_KEY = "stock_search_lru_cache";

const LEFT_TRADE_RECORD: TradeRecord = {
  id: 1,
  deal_time: "2026-01-05",
  sid: "2330",
  company_name: "台積電",
  deal_price: 600,
  deal_quantity: 1000,
  handling_fee: 855,
};

/**
 * Leaves in the browser the account data that ACCT-R17 lists, where the app keeps it:
 * the trade records and their sync progress in IndexedDB, a favorite in the store,
 * the recently opened stocks in `localStorage`, and a return URL. The service worker
 * keeps no account data (service-worker.test.tsx).
 */
export async function leaveAccountData(store: AppStore): Promise<void> {
  await LocalDatabase.prepareForAccount(TEST_ACCOUNT.id);
  await LocalDatabase.applyTradeRecordSyncResponse({
    last_revision: 3,
    updates: [LEFT_TRADE_RECORD],
    deletes: [],
    is_full_snapshot: true,
  });
  store.dispatch(fakeAddToFavorites("2330"));
  localStorage.setItem(RECENT_STOCKS_KEY, JSON.stringify(["2330"]));
  rememberReturnUrl("/plans");
}

/**
 * Checks that none of the data `leaveAccountData` left is still in the browser, and
 * that the cleanup has finished. `store` is the store of the page as it is now, such
 * as the one `reloadApp` returns. When the login ended, the page remembers the URL it
 * opened after the cleanup (ACCT-R5): pass `isReturnUrlKept` and check where the next
 * login lands. Otherwise the return URL is read, which uses it up.
 */
export async function expectAccountDataCleared(
  store: AppStore,
  { isReturnUrlKept = false }: { isReturnUrlKept?: boolean } = {},
): Promise<void> {
  expect(await LocalDatabase.getTradeRecords()).toEqual([]);
  expect(await LocalDatabase.getTradeRecordsLastRevision()).toBe(0);
  expect(await LocalDatabase.hasAccountData()).toBe(false);
  expect(store.getState().memo.favorites).toEqual([]);
  expect(localStorage.getItem(RECENT_STOCKS_KEY)).toBeNull();
  expect(localStorage.getItem(SESSION_CLEANUP_KEY)).toBeNull();

  // A login now would land on the dashboard.
  if (!isReturnUrlKept) expect(consumeReturnUrl()).toBe("/");
}

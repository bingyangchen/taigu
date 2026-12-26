import { waitFor } from "@testing-library/react";
import { expect } from "vitest";

import { ACCOUNT_DATA_KINDS, selectLoadStatus } from "../redux/slices/LoadStatusSlice";
import { type AppStore, store } from "../redux/store";
import type { Account, MarketIndex, StockInfo } from "../types";
import { stubLoginState } from "./account";
import { type FetchStub, stubFetch } from "./fetch";

/** What `market/market-index` returns before the market index has any data. */
export const EMPTY_MARKET_INDEX: MarketIndex = {
  dates: { tse: null, otc: null },
  tse: { yesterday_price: 0, last_fluct_price: 0 },
  otc: { yesterday_price: 0, last_fluct_price: 0 },
};

interface MainStartupOptions {
  favoriteSids?: string[];
  quotes?: Record<string, StockInfo>;
}

/**
 * Answers every read that `Main`'s pages, such as the dashboard, send when they open,
 * as the backend does for an account with no records, plans or discounts, and no
 * favorites but `favoriteSids`, on a day before the market index has any data. Each
 * stock in `quotes` has that quote, by stock ID; `market/current-stock-info` leaves
 * out the others, as the backend does for a code that is not a security. It reads `quotes`
 * at each request, so a test that changes the object in place, such as a new close
 * price, gets the change at the next request. The login is
 * `stubLoginState`'s. A test that needs another answer sets it with `backend.on`
 * afterwards, which replaces the rule.
 */
export function stubMainStartup(
  backend: FetchStub,
  { favoriteSids = [], quotes = {} }: MainStartupOptions = {},
): void {
  backend.on("get", "market/market-index", { body: EMPTY_MARKET_INDEX });
  backend.on("get", "trade-records", {
    body: { last_revision: 0, updates: [], deletes: [], is_full_snapshot: true },
  });
  backend.on("get", "cash-dividends", { body: { data: [] } });
  backend.on("get", "favorites", { body: { data: favoriteSids } });
  backend.on("get", "trade-plans", { body: { data: [] } });
  backend.on("get", "handling-fee/discount", { body: { data: [] } });
  backend.on("get", "market/current-stock-info", ({ query }) => ({
    body: Object.fromEntries(
      (query.get("sids") ?? "")
        .split(",")
        .filter((sid) => sid in quotes)
        .map((sid) => [sid, quotes[sid]]),
    ),
  }));
}

/**
 * Starts a backend stub for a whole-app test. Logged in as `loggedInAs`, it answers
 * `Main`'s startup reads as `stubMainStartup` does with `favoriteSids` and `quotes`,
 * reading `quotes` at each request, so changing it in place shows at the next one.
 * Logged out (`loggedInAs: null`), it answers only the login check, as the backend
 * answers every data read then with 401, so a page that reads data before it sends
 * the user to the welcome page fails the test with unanswered requests.
 */
export function stubAppBackend(
  options: ({ loggedInAs: Account } & MainStartupOptions) | { loggedInAs: null },
): FetchStub {
  const backend = stubFetch();
  stubLoginState(backend, options.loggedInAs);
  if (options.loggedInAs !== null) stubMainStartup(backend, options);
  return backend;
}

/**
 * Waits until `Main` has handled the reads it sends when it opens: each kind of the
 * account's data, and the quotes of the stocks the account holds, which it asks for
 * once the trade records arrive, with or without holdings. A test that ends sooner
 * leaves requests to be sent after its stub is gone, which fail the next test. After
 * `reloadApp`, pass the store it returns.
 */
export async function waitForMainStartup(appStore: AppStore = store): Promise<void> {
  await waitFor(() => {
    const rootState = appStore.getState();
    expect(rootState.stockInfo.holdingPriceStatus).not.toBe("idle");
    for (const kind of ACCOUNT_DATA_KINDS) {
      expect(selectLoadStatus(rootState, [kind])).not.toBe("loading");
    }
  });
}

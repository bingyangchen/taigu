import { waitFor } from "@testing-library/react";
import { expect } from "vitest";

import tradeRecordReducer from "../redux/slices/TradeRecordSlice";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import type { FetchStub } from "./fetch";
import { stubWorker } from "./worker";

/**
 * Answers what Main loads when it opens, for an account with no data except the
 * favorites `favoriteSids`. The trade records worker, which jsdom lacks, answers with
 * an empty state.
 */
export function stubMainStartup(backend: FetchStub, favoriteSids: string[] = []): void {
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "market/market-index", {});
  backend.on("get", "trade-records", {
    body: { last_revision: 0, updates: [], deletes: [], is_full_snapshot: true },
  });
  backend.on("get", "cash-dividends", { body: { data: [] } });
  backend.on("get", "favorites", { body: { data: favoriteSids } });
  backend.on("get", "trade-plans", { body: { data: [] } });
  backend.on("get", "handling-fee/discount", { body: { data: [] } });
  backend.on("get", "market/current-stock-info", {});
  const emptyState = tradeRecordReducer(undefined, { type: "" });
  stubWorker((tradeRecords) => ({ ...emptyState, tradeRecords }));
}

/**
 * Waits for Main's last startup request: the prices of the holdings, which it asks
 * for, with no `sids` for an account that holds nothing, after the trade records
 * arrive. A test that ends sooner leaves the requests to be sent once the stub is gone.
 */
export async function waitForMainStartup(backend: FetchStub): Promise<void> {
  await waitFor(() =>
    expect(
      backend
        .requestsTo("get", "market/current-stock-info")
        .some((request) => !request.query.has("sids")),
    ).toBe(true),
  );
}

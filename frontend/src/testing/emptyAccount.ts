import { screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

import { store } from "../redux/store";
import type { Account } from "../types";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import { type FetchStub, stubFetch } from "./fetch";
import { getCurrentPath } from "./router";
import { computeTradeRecordState, stubWorker } from "./worker";

/**
 * Answers what the pages under `Main` load, such as the dashboard, as the backend does
 * for an account that has no records, plans, favorites or discounts yet, on a day
 * without quotes. The login itself is `stubLoginState`'s.
 */
export async function stubEmptyAccountData(backend: FetchStub): Promise<void> {
  backend.on("get", "market/market-index", { body: { tse: {}, otc: {}, date: null } });
  backend.on("get", "market/current-stock-info", { body: {} });
  for (const endpoint of [
    "cash-dividends",
    "favorites",
    "trade-plans",
    "handling-fee/discount",
  ]) {
    backend.on("get", endpoint, { body: { data: [] } });
  }
  backend.on("get", "trade-records", {
    body: { last_revision: 0, updates: [], deletes: [], is_full_snapshot: true },
  });
  const tradeRecordState = await computeTradeRecordState([]);
  stubWorker(() => tradeRecordState);
}

/** Stubs a backend where `account` is logged in and has no data yet. */
export async function stubLoggedInEmptyAccount(
  account: Account = TEST_ACCOUNT,
): Promise<FetchStub> {
  const backend = stubFetch();
  stubLoginState(backend, account);
  await stubEmptyAccountData(backend);
  return backend;
}

/**
 * Waits until the dashboard shows and has loaded the account's records, which it
 * loads last. Pass the store `reloadApp` returns after a reload.
 */
export async function expectEmptyDashboard(appStore = store): Promise<void> {
  expect(await screen.findByText("年化報酬率")).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/");
  await waitFor(() => expect(appStore.getState().tradeRecord.hasLoaded).toBe(true));
}

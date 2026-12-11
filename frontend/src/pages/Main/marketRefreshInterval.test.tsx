import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { STANDARD_ACCOUNT, stubLoginState, TEST_ACCOUNT } from "../../testing/account";
import { endRipples } from "../../testing/animation";
import { renderApp } from "../../testing/app";
import { type FetchStub, stubFetch } from "../../testing/fetch";
import { stubMainStartup } from "../../testing/mainStartup";
import { getCurrentPath } from "../../testing/router";
import { DESKTOP, mockViewport } from "../../testing/viewport";
import type { Account, TradeRecord } from "../../types";

const HOLDING: TradeRecord = {
  id: 1,
  deal_time: "2026-01-05",
  sid: "2330",
  company_name: "台積電",
  deal_price: 1000,
  deal_quantity: 1000,
  handling_fee: 0,
};

let backend: FetchStub;
const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

function stubBackend(account: Account, favoriteSids: string[] = []): void {
  backend = stubFetch();
  stubLoginState(backend, account);
  stubMainStartup(backend, {
    favoriteSids,
    quotes: Object.fromEntries(
      [HOLDING.sid, ...favoriteSids].map((sid) => [
        sid,
        { sid, name: sid, close: 100, fluct_price: 0, quantity: 0 },
      ]),
    ),
  });
  backend.on("get", "trade-records", {
    body: { last_revision: 1, updates: [HOLDING], deletes: [], is_full_snapshot: true },
  });
}

beforeEach(() => {
  // The local database runs on setImmediate, which stays real so that it finishes
  // without the clock moving.
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    now: new Date("2026-11-24T10:00:00+08:00"),
  });
  mockViewport(DESKTOP);
});

afterEach(() => {
  vi.useRealTimers();
});

async function advance(milliseconds: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

/** Lets one round of pending requests and renders run, without moving the clock. */
async function runPendingWork(): Promise<void> {
  await advance(0);
  await act(() => new Promise((resolve) => setImmediate(resolve)));
}

/**
 * Lets the pending requests and renders run, without moving the clock, until `check`
 * passes. `waitFor` cannot do this: it moves the fake clock while it waits.
 */
async function settleUntil(check: () => void): Promise<void> {
  for (let round = 1; ; round++) {
    await runPendingWork();
    try {
      check();
      return;
    } catch (error) {
      if (round === 200) throw error;
    }
  }
}

/**
 * Lets the pending requests and renders run for a while, without moving the clock,
 * before a check that nothing more was asked for.
 */
async function settle(): Promise<void> {
  for (let round = 0; round < 30; round++) await runPendingWork();
}

/** How many times the page has asked for the price of every one of `sids`. */
const countPriceRequests = (...sids: string[]): number =>
  backend.requestsTo("get", "market/current-stock-info").filter((request) => {
    const requested = (request.query.get("sids") ?? "").split(",");
    return sids.every((sid) => requested.includes(sid));
  }).length;

const countIndexRequests = (): number =>
  backend.requestsTo("get", "market/market-index").length;

/** Follows the link named `name` and waits until the app shows `path`. */
async function clickLink(name: RegExp | string, path: string): Promise<void> {
  await user.click(screen.getByRole("link", { name }));
  act(() => endRipples());
  await settleUntil(() => expect(getCurrentPath()).toBe(path));
}

/** Waits until the page has asked once for 2330's price and once for the indexes. */
const settleUntilFirstRequests = (): Promise<void> =>
  settleUntil(() => {
    expect(countPriceRequests("2330")).toBe(1);
    expect(countIndexRequests()).toBe(1);
  });

test("[MKT-R11.1] refreshes the holdings and indexes every 30 seconds on Standard", async () => {
  stubBackend(STANDARD_ACCOUNT);
  renderApp("/");
  await settleUntil(() => expect(screen.getByText("投入金額")).toBeVisible());
  await settleUntilFirstRequests();

  for (let refresh = 1; refresh <= 4; refresh++) {
    await advance(29_999);
    expect(countPriceRequests("2330")).toBe(refresh);
    expect(countIndexRequests()).toBe(refresh);
    await advance(1);
    expect(countPriceRequests("2330")).toBe(refresh + 1);
    expect(countIndexRequests()).toBe(refresh + 1);
  }
});

test("[MKT-R11.2] refreshes the holdings and indexes once in 11 minutes on Free", async () => {
  stubBackend(TEST_ACCOUNT);
  renderApp("/");
  await settleUntilFirstRequests();

  await advance(599_999);
  expect(countPriceRequests("2330")).toBe(1);
  expect(countIndexRequests()).toBe(1);
  await advance(1);
  expect(countPriceRequests("2330")).toBe(2);
  expect(countIndexRequests()).toBe(2);
  await advance(60_000);
  expect(countPriceRequests("2330")).toBe(2);
  expect(countIndexRequests()).toBe(2);
});

test("[MKT-R11.3] pauses on the settings page and refreshes at once on return", async () => {
  stubBackend(STANDARD_ACCOUNT);
  renderApp("/");
  await settleUntilFirstRequests();
  await clickLink(/查看帳號與設定/, "/settings");
  await settle();
  const priceRequests = countPriceRequests("2330");
  const indexRequests = countIndexRequests();

  await advance(60_000);
  expect(countPriceRequests("2330")).toBe(priceRequests);
  expect(countIndexRequests()).toBe(indexRequests);

  await user.click(screen.getByRole("button", { name: "回儀表板" }));
  await settleUntil(() => {
    expect(getCurrentPath()).toBe("/");
    expect(countPriceRequests("2330")).toBe(priceRequests + 1);
    expect(countIndexRequests()).toBe(indexRequests + 1);
  });
});

test("[MKT-R12.1] refreshes the favorites every 30 seconds only on the 關注 tab", async () => {
  stubBackend(STANDARD_ACCOUNT, ["2317", "2454"]);
  renderApp("/market");
  await settleUntil(() =>
    expect(screen.getByRole("tab", { name: "關注" })).toBeVisible(),
  );
  await user.click(screen.getByRole("tab", { name: "關注" }));
  await clickLink(/^儀表板/, "/");
  await settle();
  const before = countPriceRequests("2317", "2454");

  await clickLink(/^市場/, "/market");
  await settleUntil(() => expect(countPriceRequests("2317", "2454")).toBe(before + 1));
  await advance(30_000);
  expect(countPriceRequests("2317", "2454")).toBe(before + 2);
  await advance(30_000);
  expect(countPriceRequests("2317", "2454")).toBe(before + 3);
  await advance(10_000);

  await user.click(screen.getByRole("tab", { name: "持股" }));
  await settle();
  await advance(60_000);
  expect(countPriceRequests("2317", "2454")).toBe(before + 3);
});

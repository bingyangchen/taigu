import { act, screen, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";

import Modal from "../components/Modal/Modal";
import { getViewHistory } from "../pages/Main/viewHistory";
import { pushToast } from "../redux/slices/ToastSlice";
import { store } from "../redux/store";
import LocalDatabase from "../storage/localDatabase";
import type { StockInfo, TradeRecord } from "../types";
import Api from "../utils/api";
import Env from "../utils/env";
import { getDocumentSessionVersion, SESSION_VERSION_KEY } from "../utils/session";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import { renderApp } from "./app";
import { reloadApp, renderInApp, resetAppStateWhenTestEnds } from "./appEnvironment";
import { getRenderedChartOptions } from "./chart";
import { type FetchStub, stubFetch } from "./fetch";
import { stubAppBackend, stubMainStartup, waitForMainStartup } from "./mainStartup";
import { getCurrentPath, pressBack, renderInBrowserRouter } from "./router";
import { mockViewport, PHONE_PORTRAIT } from "./viewport";

test("a logged-out user is sent to the welcome page", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubAppBackend({ loggedInAs: null });
  renderApp("/settings");
  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
  // Clearing the account data started a new session, which the next test checks.
  expect(localStorage.getItem(SESSION_VERSION_KEY)).toBeTruthy();
});

// The logout above leaves a new session version, which the reset must accept as a
// newly loaded document does, or `Api` refuses every request of this test.
test("the next test's requests still reach the backend after a logout", async () => {
  const backend = stubFetch();
  backend.on("get", "market/company-names", { body: {} });
  await Api.sendRequest("market/company-names", "get");
  expect(backend.requestsTo("get", "market/company-names")).toHaveLength(1);
});

test("a reload starts the app anew on the same history entry", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  const router = renderApp("/welcome");
  await act(() => router.navigate("/login"));
  await act(() => store.dispatch(pushToast({ type: "success", text: "提示" })));
  sessionStorage.setItem("kept", "1");

  const reloaded = await reloadApp();

  expect(await screen.findByRole("button", { name: /Google/ })).toBeInTheDocument();
  expect(getCurrentPath()).toBe("/login");
  expect(reloaded.store).not.toBe(store);
  expect(reloaded.store.getState().toast.toasts).toEqual([]);
  expect(sessionStorage.getItem("kept")).toBe("1");
  await pressBack();
  expect(getCurrentPath()).toBe("/welcome");
});

test("a reload drops the UI-state hash before the router reads the URL", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  renderApp("/login");
  // A modal's history entry, as a reload finds it after Back from ECPay.
  window.history.replaceState(window.history.state, "", "/login##");

  const { router } = await reloadApp();

  expect(router.state.location.hash).toBe("");
  expect(window.location.hash).toBe("");
  expect(await screen.findByRole("button", { name: /Google/ })).toBeInTheDocument();
});

test("a reload keeps any other hash", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubLoginState(stubFetch(), null);
  renderApp("/login");
  window.history.replaceState(window.history.state, "", "/login#section");

  const { router } = await reloadApp();

  expect(router.state.location.hash).toBe("#section");
});

// The reloaded login check clears the account through `Api`, which must already
// report to the new store, or the page shows that Taigu cannot be reached.
test("a reload after the login ended sends the user to the welcome page", async () => {
  mockViewport(PHONE_PORTRAIT);
  const backend = stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  renderApp("/settings");
  expect(await screen.findByText(TEST_ACCOUNT.username)).toBeInTheDocument();
  backend.on("post", "account/logout", () => {
    stubLoginState(backend, null);
    return {};
  });
  await act(() => Api.sendRequest("account/logout", "post", new URLSearchParams()));

  await reloadApp();

  await waitFor(() => expect(getCurrentPath()).toBe("/welcome"));
  expect(screen.queryByText("無法連上 Taigu")).not.toBeInTheDocument();
});

let sessionVersionOfLastTest = "";
const RECORDS_ENTRY = {
  pathname: "/records",
  search: "",
  hash: "",
  state: null,
  key: "a",
};

test("a test leaves a cookie and a list's search text", () => {
  renderInApp([{ path: "/", element: null }]);
  document.cookie = "theme=dark; path=/";
  sessionVersionOfLastTest = getDocumentSessionVersion();
  getViewHistory().save(RECORDS_ENTRY, {
    list: { numberToShow: 20, searchKeyword: "2330" },
  });
  expect(getViewHistory().get(RECORDS_ENTRY, "POP")).toBeDefined();
});

// Left by the test above, they showed in this test's page: the search text in its list.
test("the next test starts without them, as in a new browser profile", () => {
  expect(document.cookie).toBe("");
  expect(getDocumentSessionVersion()).not.toBe(sessionVersionOfLastTest);
  expect(getViewHistory().get(RECORDS_ENTRY, "POP")).toBeUndefined();
});

test("a test that renders no page leaves the app's state behind", async () => {
  resetAppStateWhenTestEnds();
  window.history.pushState(null, "", "/records?tab=sells");
  localStorage.setItem("left-behind", "1");
  sessionStorage.setItem("left-behind", "1");
  store.dispatch(pushToast({ type: "success", text: "提示" }));
  await LocalDatabase.prepareForAccount(TEST_ACCOUNT.id);
  sessionVersionOfLastTest = getDocumentSessionVersion();
});

test("the next test starts from a new tab of a new profile", async () => {
  expect(window.location.pathname + window.location.search).toBe("/");
  expect(localStorage.getItem("left-behind")).toBeNull();
  expect(sessionStorage.getItem("left-behind")).toBeNull();
  expect(store.getState().toast.toasts).toEqual([]);
  expect(await LocalDatabase.hasAccountData()).toBe(false);
  expect(getDocumentSessionVersion()).not.toBe(sessionVersionOfLastTest);
});

test("a test ends with a modal open", async () => {
  renderInBrowserRouter([{ path: "/", element: <Modal title="提示" /> }]);
  await waitFor(() => expect(window.location.hash).toBe("##"));
});

// The modal above goes back when it unmounts at the end of its test; that step back
// moved this test's page to the entry before it.
test("the next test's page stays where it opened", async () => {
  renderInBrowserRouter(
    [
      { path: "/", element: <p>首頁</p> },
      { path: "/next", element: <p>下一頁</p> },
    ],
    { initialPath: "/next" },
  );
  await act(() => new Promise((resolve) => setTimeout(resolve, 10)));

  expect(getCurrentPath()).toBe("/next");
  expect(window.location.pathname).toBe("/next");
});

test("a page can scroll an element, which jsdom cannot", () => {
  expect(() => document.createElement("div").scrollTo({ top: 0 })).not.toThrow();
});

test("Main opens for an account with no data but favorites", async () => {
  mockViewport(PHONE_PORTRAIT);
  stubAppBackend({ loggedInAs: TEST_ACCOUNT, favoriteSids: ["2330"] });
  renderApp("/");

  await waitForMainStartup();
  expect(store.getState().stockInfo.holdingPriceStatus).toBe("ready");
  expect(
    await screen.findByRole("heading", { name: "記下你的第一筆交易" }),
  ).toBeInTheDocument();
  expect(store.getState().memo.favorites).toEqual(["2330"]);
});

const QUOTE_2330 = {
  sid: "2330",
  name: "台積電",
  quantity: 1000,
  close: 600,
  fluct_price: 5,
  date: "2026-01-05",
  security_type: "stock",
} as const;

const TRADE_RECORDS_2330: TradeRecord[] = [600, 610].map((price, index) => ({
  id: index + 1,
  sid: "2330",
  company_name: "台積電",
  deal_time: `2026-01-0${index + 2}`,
  deal_price: price,
  deal_quantity: 1,
  handling_fee: 0,
}));

function answerTradeRecords(backend: FetchStub, tradeRecords: TradeRecord[]): void {
  backend.on("get", "trade-records", {
    body: {
      last_revision: tradeRecords.length,
      updates: tradeRecords,
      deletes: [],
      is_full_snapshot: true,
    },
  });
}

// With holdings, Main asks for their quotes with `sids`; the startup wait must still
// return only once those quotes are in the store.
test("Main opens for an account that holds a stock", async () => {
  mockViewport(PHONE_PORTRAIT);
  const backend = stubAppBackend({
    loggedInAs: TEST_ACCOUNT,
    quotes: { "2330": QUOTE_2330 },
  });
  answerTradeRecords(backend, TRADE_RECORDS_2330);
  renderApp("/");

  await waitForMainStartup();
  expect(store.getState().stockInfo.holdingPriceStatus).toBe("ready");
  expect(store.getState().stockInfo.sidStockInfoMap["2330"]).toEqual(QUOTE_2330);
});

test("the startup stub quotes only the stocks given a quote", async () => {
  const backend = stubFetch();
  stubMainStartup(backend, { quotes: { "2330": QUOTE_2330 } });

  const response = await fetch(
    `${Env.backendUrl}market/current-stock-info?sids=2330,2317`,
  );

  expect(await response.json()).toEqual({ "2330": QUOTE_2330 });
});

// A test of a price that changes during the test edits its quotes in place.
test("the startup stub quotes from the given object at each request", async () => {
  const quotes: Record<string, StockInfo> = { "2330": QUOTE_2330 };
  stubAppBackend({ loggedInAs: TEST_ACCOUNT, quotes });
  const readQuotes = async () =>
    (await fetch(`${Env.backendUrl}market/current-stock-info?sids=2330,2317`)).json();
  expect(await readQuotes()).toEqual({ "2330": QUOTE_2330 });

  const newQuote = { ...QUOTE_2330, close: 610 };
  quotes["2330"] = newQuote;
  quotes["2317"] = { ...QUOTE_2330, sid: "2317", name: "鴻海" };

  expect(await readQuotes()).toEqual({
    "2330": newQuote,
    "2317": { ...QUOTE_2330, sid: "2317", name: "鴻海" },
  });
});

// The details page starts both workers; each must get its own worker's answer, or
// the histogram receives the trade record state and the page fails.
test("a stock's details page draws the histogram from the app's own workers", async () => {
  mockViewport(PHONE_PORTRAIT);
  const backend = stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  answerTradeRecords(backend, TRADE_RECORDS_2330);
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
  backend.on("get", "market/company-names", { body: { "2330": "台積電" } });
  renderApp("/market/2330");

  await waitFor(() =>
    expect(
      getRenderedChartOptions().map(
        (option) => (option.dataset as { source?: unknown }[] | undefined)?.[0]?.source,
      ),
    ).toContainEqual([[600], [610]]),
  );
});

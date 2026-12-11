import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, expect, test } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { type FetchStub, stubFetch } from "../../../testing/fetch";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import { computeTradeRecordState, stubWorker } from "../../../testing/worker";
import type { StockInfo } from "../../../types";

const user = userEvent.setup();
let backend: FetchStub;

/** The stock list as the backend searches it. */
let stocks: StockInfo[];

function makeStock(
  sid: string,
  name: string,
  close: number,
  fluctPrice = 0,
): StockInfo {
  return { sid, name, close, fluct_price: fluctPrice, quantity: 1000 };
}

beforeAll(async () => {
  // jsdom has no Worker. The user has no trade records, so the trade records worker
  // would post the state of none.
  const noRecords = await computeTradeRecordState([]);
  stubWorker(() => noRecords);
});

beforeEach(() => {
  stocks = [makeStock("2330", "台積電", 1010, 10)];
  backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "market/market-index", {
    body: { date: null, dates: { tse: null, otc: null }, tse: {}, otc: {} },
  });
  backend.on("get", "trade-records", {
    body: { last_revision: 0, updates: [], deletes: [], is_full_snapshot: true },
  });
  for (const endpoint of [
    "cash-dividends",
    "favorites",
    "trade-plans",
    "handling-fee/discount",
  ]) {
    backend.on("get", endpoint, { body: { data: [] } });
  }
  backend.on("get", "market/search", ({ query }) => {
    const keyword = query.get("keyword") ?? "";
    return {
      body: {
        data: stocks.filter(
          (stock) => stock.sid.includes(keyword) || stock.name.includes(keyword),
        ),
      },
    };
  });
  backend.on("get", "market/current-stock-info", ({ query }) => {
    const sids = (query.get("sids") ?? "").split(",");
    return {
      body: Object.fromEntries(
        stocks
          .filter((stock) => sids.includes(stock.sid))
          .map((stock) => [stock.sid, stock]),
      ),
    };
  });
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
});

async function typeSearch(keyword: string): Promise<void> {
  await screen.findByRole("combobox");
  await user.type(screen.getByRole("combobox"), keyword);
}

/** The search results, as the rows' text, in order. */
const getResultRows = (): string[] =>
  screen.getAllByRole("option").map((option) => option.textContent ?? "");

test("[MKT-R17.1] opens the chosen stock in place of the search page", async () => {
  mockViewport(PHONE_PORTRAIT);
  renderApp("/");
  await user.click(await screen.findByRole("button", { name: "新增或搜尋" }));
  await user.click(screen.getByRole("button", { name: "搜尋" }));
  await waitFor(() => expect(getCurrentPath()).toBe("/search"));

  await typeSearch("2330");
  const row = await screen.findByRole("option", { name: /台積電/ });
  expect(within(row).getByText("台積電")).toBeVisible();
  expect(within(row).getByText("2330")).toBeVisible();
  expect(within(row).getByText("1010")).toBeVisible();
  expect(within(row).getByText("▲10.00 (1.00%)")).toBeVisible();
  await user.click(row);
  act(() => endRipples());

  await waitFor(() => expect(getCurrentPath()).toBe("/market/2330"));
  await pressBack();
  expect(getCurrentPath()).toBe("/");
});

test("[MKT-R18.1] puts the 11th stock first and drops the oldest", async () => {
  mockViewport(DESKTOP);
  stocks = Array.from({ length: 11 }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return makeStock(`T${number}`, `測試股${number}`, 10);
  });
  const lastTen = [
    "T10",
    "T09",
    "T08",
    "T07",
    "T06",
    "T05",
    "T04",
    "T03",
    "T02",
    "T01",
  ];
  localStorage.setItem("stock_search_lru_cache", JSON.stringify(lastTen));
  renderApp("/");
  const openSearch = async (): Promise<void> =>
    user.click(await screen.findByRole("button", { name: "搜尋" }));

  await openSearch();
  await waitFor(() => expect(getResultRows()).toHaveLength(10));
  await typeSearch("T11");
  await user.click(await screen.findByRole("option", { name: /測試股11/ }));
  act(() => endRipples());
  await waitFor(() => expect(getCurrentPath()).toBe("/market/T11"));
  await openSearch();

  // Each row starts with the stock's name, 測試股 and two digits.
  await waitFor(() =>
    expect(getResultRows().map((row) => row.slice(0, 5))).toEqual([
      "測試股11",
      "測試股10",
      "測試股09",
      "測試股08",
      "測試股07",
      "測試股06",
      "測試股05",
      "測試股04",
      "測試股03",
      "測試股02",
    ]),
  );

  // The open window has a history entry of its own, which closing it leaves, so it
  // closes here rather than after the next test starts.
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(getCurrentPath()).toBe("/market/T11"));
});

test("[MKT-R10.1] lists a newly listed stock at a price of 0", async () => {
  mockViewport(PHONE_PORTRAIT);
  stocks = [makeStock("1101", "台泥", 0, 0)];
  renderApp("/search");

  await typeSearch("1101");
  const row = await screen.findByRole("option", { name: /台泥/ });
  expect(within(row).getByText("1101")).toBeVisible();
  expect(row.querySelector("[class*=price] [class*=price]")).toHaveTextContent(/^0$/);
  expect(within(row).getByText("0.00 (--)")).toBeVisible();
});

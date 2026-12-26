import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import { TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import type { FetchStub } from "../../../testing/fetch";
import { stubAppBackend } from "../../../testing/mainStartup";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { makeStockInfo } from "../../../testing/stockInfo";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { StockInfo } from "../../../types";

const user = userEvent.setup();
let backend: FetchStub;

let stocks: StockInfo[];

let quotes: Record<string, StockInfo>;

function makeStock(
  sid: string,
  name: string,
  close: number,
  fluctPrice = 0,
): StockInfo {
  return makeStockInfo({ sid, name, close, fluct_price: fluctPrice });
}

function setStocks(listed: StockInfo[]): void {
  stocks = listed;
  for (const sid of Object.keys(quotes)) delete quotes[sid];
  for (const stock of listed) quotes[stock.sid] = stock;
}

beforeEach(() => {
  quotes = {};
  backend = stubAppBackend({ loggedInAs: TEST_ACCOUNT, quotes });
  setStocks([makeStock("2330", "台積電", 1010, 10)]);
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
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
});

async function typeSearch(keyword: string): Promise<void> {
  await screen.findByRole("combobox");
  await user.type(screen.getByRole("combobox"), keyword);
}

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
  setStocks(
    Array.from({ length: 11 }, (_, index) => {
      const number = String(index + 1).padStart(2, "0");
      return makeStock(`T${number}`, `測試股${number}`, 10);
    }),
  );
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
  setStocks([makeStock("1101", "台泥", 0, 0)]);
  renderApp("/search");

  await typeSearch("1101");
  const row = await screen.findByRole("option", { name: /台泥/ });
  expect(within(row).getByText("1101")).toBeVisible();
  expect(within(row).getByText("0")).toBeVisible();
  expect(within(row).getByText("0.00 (--)")).toBeVisible();
});

test("[MKT-R25.1] shows 已下市 in place of a delisted stock's change", async () => {
  mockViewport(PHONE_PORTRAIT);
  setStocks([
    {
      ...makeStock("2888", "新光金", 11.8, 0.1),
      date: "2026-10-20",
      is_delisted: true,
    },
  ]);
  renderApp("/search");

  await typeSearch("2888");
  const row = await screen.findByRole("option", { name: /新光金/ });
  expect(within(row).getByText("11.8")).toBeVisible();
  expect(within(row).getByText("已下市")).toBeVisible();
  await user.click(row);
  act(() => endRipples());

  const hero = await screen.findByRole("region", { name: "新光金" });
  // The price sits right before the line of the change, its $ drawn by DollarSign.
  const change = await within(hero).findByText("已下市");
  const price = change.parentElement?.previousElementSibling;
  expect(price?.firstElementChild).toHaveClass(dollarSignStyles.main);
  expect(price?.textContent).toBe("11.8");
  expect(hero).toHaveTextContent("行情日期 2026/10/20 (二)");
});

test("[MKT-R25.5] shows 已下市 for a delisted stock that never had a quote", async () => {
  mockViewport(PHONE_PORTRAIT);
  setStocks([{ ...makeStock("6251", "定穎", 0, 0), date: null, is_delisted: true }]);
  renderApp("/search");

  await typeSearch("6251");
  const row = await screen.findByRole("option", { name: /定穎/ });
  expect(within(row).getByText("已下市")).toBeVisible();
  expect(row).not.toHaveTextContent("0.00 (--)");
  await user.click(row);
  act(() => endRipples());

  const hero = await screen.findByRole("region", { name: "定穎" });
  expect(await within(hero).findByText("已下市")).toBeVisible();
  expect(hero).not.toHaveTextContent("0.00 (--)");
});

test("[MKT-R21.1] says the stock search failed when the backend cannot be reached", async () => {
  mockViewport(DESKTOP);
  renderApp("/");
  await user.click(await screen.findByRole("button", { name: "新增交易紀錄" }));
  const editor = await screen.findByRole("dialog", { name: "新增交易紀錄" });

  backend.setReachable(false);
  await user.type(within(editor).getByRole("combobox"), "2330");

  const stockStep = within(editor).getByRole("region", { name: "股票" });
  expect(
    await within(stockStep).findByText("目前無法搜尋股票，請稍後再試。"),
  ).toBeVisible();
});

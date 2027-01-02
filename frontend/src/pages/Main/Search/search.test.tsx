import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import skeletonStyles from "../../../components/Skeleton/Skeleton.module.scss";
import { TEST_ACCOUNT } from "../../../testing/account";
import { endAnimation, endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import type { FetchStub } from "../../../testing/fetch";
import { stubAppBackend } from "../../../testing/mainStartup";
import { openFromSpeedDial } from "../../../testing/recordPages";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { makeStockInfo } from "../../../testing/stockInfo";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { StockInfo } from "../../../types";
import { addRecentSid } from "../../../utils/recentStocks";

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

async function openSearchPage(): Promise<void> {
  await openFromSpeedDial(user, "搜尋");
  await waitFor(() => expect(getCurrentPath()).toBe("/search"));
}

/**
 * The open window has a history entry of its own, which closing it leaves, so a test
 * closes it rather than let that happen after the next test starts.
 */
async function closeSearchWindow(pathBelow: string): Promise<void> {
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  await waitFor(() => expect(getCurrentPath()).toBe(pathBelow));
}

test("[MKT-R16.4] searches for text with a symbol", async () => {
  mockViewport(PHONE_PORTRAIT);
  setStocks([
    makeStock("00646", "元大S&P500", 60),
    makeStock("0055", "元大MSCI金融", 30),
  ]);
  renderApp("/search");

  await typeSearch("S&P");
  await screen.findByRole("option", { name: /元大S&P500/ });
  expect(getResultRows()).toHaveLength(1);
});

test("[MKT-R16.5] ignores the spaces around the text", async () => {
  mockViewport(PHONE_PORTRAIT);
  renderApp("/search");

  await typeSearch(" 2330 ");
  expect(await screen.findByRole("option", { name: /台積電/ })).toBeVisible();
});

test("[MKT-R16.8] says that no stock matches in the search window", async () => {
  mockViewport(DESKTOP);
  renderApp("/");
  await user.click(await screen.findByRole("button", { name: "搜尋" }));

  await typeSearch("沒有這檔");
  expect(await screen.findByText("找不到符合的股票")).toBeVisible();

  await closeSearchWindow("/");
});

test("[MKT-R16.9] keeps the recently picked stocks for blank text", async () => {
  mockViewport(PHONE_PORTRAIT);
  addRecentSid("2330");
  renderApp("/search");
  expect(await screen.findByRole("option", { name: /台積電/ })).toBeVisible();

  await typeSearch("  ");
  // Longer than the pause that starts a search.
  await new Promise((resolve) => setTimeout(resolve, 400));

  expect(screen.getByRole("option", { name: /台積電/ })).toBeVisible();
  expect(backend.requestsTo("get", "market/search")).toHaveLength(0);
});

test("[MKT-R17.1] opens the chosen stock in place of the search page", async () => {
  mockViewport(PHONE_PORTRAIT);
  renderApp("/");
  await openSearchPage();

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

const searchPageOpeners: { from: string; findButton: () => Promise<HTMLElement> }[] = [
  {
    from: "the onboarding card",
    findButton: async () => {
      renderApp("/");
      return screen.findByRole("button", { name: "搜尋股票" });
    },
  },
  {
    from: "the empty favorites",
    findButton: async () => {
      renderApp("/market");
      await user.click(await screen.findByRole("tab", { name: "關注" }));
      return screen.findByRole("button", { name: "搜尋股票" });
    },
  },
];

test.each(searchPageOpeners)(
  "focuses the search field during the click on $from",
  async ({ findButton }) => {
    // iOS leaves the keyboard closed for a field that takes focus after the click.
    mockViewport(PHONE_PORTRAIT);
    const button = await findButton();

    act(() => {
      button.click();

      // Checked before `act` ends, which renders what React left for after the click.
      expect(screen.getByRole("combobox")).toHaveFocus();
    });
    expect(getCurrentPath()).toBe("/search");
  },
);

test("focuses a field during the click on the add button's menu, before the search page opens", async () => {
  // iOS opens the keyboard only for a field that takes focus during the click, and keeps
  // it open for the search field that takes focus from it.
  mockViewport(PHONE_PORTRAIT);
  renderApp("/");
  await user.click(await screen.findByRole("button", { name: "新增或搜尋" }));
  const option = screen.getByRole("button", { name: "搜尋" });

  act(() => {
    option.click();

    expect(document.activeElement).toBeInstanceOf(HTMLInputElement);
  });
  expect(getCurrentPath()).toBe("/");

  act(() => endAnimation(option));

  expect(getCurrentPath()).toBe("/search");
  expect(screen.getByRole("combobox")).toHaveFocus();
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
  for (const sid of lastTen.toReversed()) addRecentSid(sid);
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

  await closeSearchWindow("/market/T11");
});

test("[MKT-R18.2] reads the recently picked stocks again", async () => {
  mockViewport(PHONE_PORTRAIT);
  addRecentSid("2330");
  renderApp("/");
  await screen.findByRole("button", { name: "新增或搜尋" });

  backend.setReachable(false);
  await openSearchPage();
  expect(await screen.findByText("目前無法取得最近點選過的股票")).toBeVisible();

  backend.setReachable(true);
  await user.click(screen.getByRole("button", { name: "重試" }));
  expect(await screen.findByRole("option", { name: /台積電/ })).toBeVisible();
  expect(screen.queryByText("目前無法取得最近點選過的股票")).not.toBeInTheDocument();
});

test("[MKT-R18.3] moves a stock picked again to the front", async () => {
  mockViewport(DESKTOP);
  setStocks([
    makeStock("2330", "台積電", 1010),
    makeStock("2317", "鴻海", 200),
    makeStock("2454", "聯發科", 1400),
  ]);
  for (const sid of ["2454", "2317", "2330"]) addRecentSid(sid);
  renderApp("/");
  const getNames = (): string[] =>
    getResultRows().map((row) => /^\D+/.exec(row)?.[0] ?? "");

  await user.click(await screen.findByRole("button", { name: "搜尋" }));
  await user.click(await screen.findByRole("option", { name: /聯發科/ }));
  act(() => endRipples());
  await waitFor(() => expect(getCurrentPath()).toBe("/market/2454"));
  await user.click(await screen.findByRole("button", { name: "搜尋" }));

  await waitFor(() => expect(getNames()).toEqual(["聯發科", "台積電", "鴻海"]));

  await closeSearchWindow("/market/2454");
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

async function failSearchInEditor(): Promise<HTMLElement> {
  mockViewport(DESKTOP);
  renderApp("/");
  await user.click(await screen.findByRole("button", { name: "新增交易紀錄" }));
  const editor = await screen.findByRole("dialog", { name: "新增交易紀錄" });

  backend.setReachable(false);
  await user.type(within(editor).getByRole("combobox"), "2330");

  const stockStep = within(editor).getByRole("region", { name: "股票" });
  await within(stockStep).findByRole("button", { name: "重試" });
  return stockStep;
}

test("[MKT-R21.1] says the stock search failed when the backend cannot be reached", async () => {
  const stockStep = await failSearchInEditor();
  expect(within(stockStep).getByText("目前無法搜尋股票，請稍後再試。")).toBeVisible();
});

test("[MKT-R21.2] searches again from the search page", async () => {
  mockViewport(PHONE_PORTRAIT);
  renderApp("/search");
  await screen.findByRole("combobox");

  backend.setReachable(false);
  await typeSearch("2330");
  expect(await screen.findByText("目前無法搜尋股票")).toBeVisible();

  backend.setReachable(true);
  await user.click(screen.getByRole("button", { name: "重試" }));
  expect(await screen.findByRole("option", { name: /台積電/ })).toBeVisible();
  expect(screen.queryByText("目前無法搜尋股票")).not.toBeInTheDocument();
});

test("[MKT-R21.3] searches again from the stock field", async () => {
  const stockStep = await failSearchInEditor();

  backend.setReachable(true);
  await user.click(within(stockStep).getByRole("button", { name: "重試" }));
  expect(
    await within(stockStep).findByRole("option", { name: /台積電/ }),
  ).toBeVisible();
  expect(
    within(stockStep).queryByText("請從搜尋結果選擇一檔股票"),
  ).not.toBeInTheDocument();
});

test("[MKT-R21.4] lists no stock of the previous text while it searches", async () => {
  mockViewport(PHONE_PORTRAIT);
  setStocks([makeStock("2330", "台積電", 1010), makeStock("2317", "鴻海", 200)]);
  renderApp("/search");
  await typeSearch("2330");
  await screen.findByRole("option", { name: /台積電/ });

  let sendAnswer = (): void => {};
  backend.on("get", "market/search", ({ query }) => {
    if (query.get("keyword") !== "2317") return undefined;
    return new Promise((resolve) => {
      sendAnswer = () => resolve({ body: { data: [quotes["2317"]] } });
    });
  });
  await user.clear(screen.getByRole("combobox"));
  await typeSearch("2317");
  await waitFor(() =>
    expect(backend.requestsTo("get", "market/search")).toHaveLength(2),
  );
  expect(document.querySelector(`.${skeletonStyles.skeleton}`)).toBeVisible();
  expect(screen.queryByRole("option")).not.toBeInTheDocument();

  sendAnswer();
  expect(await screen.findByRole("option", { name: /鴻海/ })).toBeVisible();
});

test("lists the stocks of the latest text when an earlier answer arrives last", async () => {
  mockViewport(PHONE_PORTRAIT);
  setStocks([makeStock("2330", "台積電", 1010), makeStock("2317", "鴻海", 200)]);
  let sendFirstAnswer = (): void => {};
  backend.on("get", "market/search", ({ query }) => {
    if (query.get("keyword") === "2317") return { body: { data: [quotes["2317"]] } };
    return new Promise((resolve) => {
      sendFirstAnswer = () => resolve({ body: { data: [quotes["2330"]] } });
    });
  });
  renderApp("/search");
  await typeSearch("2330");
  await waitFor(() =>
    expect(backend.requestsTo("get", "market/search")).toHaveLength(1),
  );
  await user.clear(screen.getByRole("combobox"));
  await typeSearch("2317");
  await screen.findByRole("option", { name: /鴻海/ });

  await act(async () => sendFirstAnswer());
  expect(screen.getByRole("option", { name: /鴻海/ })).toBeVisible();
  expect(screen.queryByRole("option", { name: /台積電/ })).not.toBeInTheDocument();
});

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";

import { IconHeart, IconHeartFill } from "../../icons";
import { TEST_ACCOUNT } from "../../testing/account";
import { renderApp } from "../../testing/app";
import { reloadApp } from "../../testing/appEnvironment";
import { getByCombinedText } from "../../testing/combinedText";
import type { FetchStub } from "../../testing/fetch";
import { stubAppBackend } from "../../testing/mainStartup";
import { getCurrentPath } from "../../testing/router";
import { makeStockInfo } from "../../testing/stockInfo";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import type { StockInfo } from "../../types";

vi.mock("../../components/HistoricalPriceLineChart/HistoricalPriceLineChart", () => ({
  default: () => null,
}));
vi.mock("../../components/StockIntradayLineChart/StockIntradayLineChart", () => ({
  default: () => null,
}));

const NAMES: Record<string, string> = {
  "2330": "台積電",
  "2317": "鴻海",
  "1301": "台塑",
  "2412": "中華電",
  "3008": "大立光",
  "2888": "新光金",
};

const user = userEvent.setup();
let backend: FetchStub;

let savedFavorites: string[];

/** What the price endpoint answers for each stock; a test changes it in place. */
let quotes: Record<string, StockInfo>;

const quote = (
  sid: string,
  close: number,
  fluctPrice: number,
  quantity = 3_500_000,
): StockInfo =>
  makeStockInfo({ sid, name: NAMES[sid], close, fluct_price: fluctPrice, quantity });

beforeEach(() => {
  mockViewport(DESKTOP);
  savedFavorites = [];
  // Every stock has a price, from which the pages take its name.
  quotes = Object.fromEntries(
    Object.keys(NAMES).map((sid) => [sid, quote(sid, 100, 0)]),
  );
  backend = stubAppBackend({ loggedInAs: TEST_ACCOUNT, quotes });
  backend.on("get", "favorites", () => ({ body: { data: [...savedFavorites] } }));
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
  for (const sid of Object.keys(NAMES)) {
    backend.on("post", `favorites/${sid}`, () => {
      if (!savedFavorites.includes(sid)) savedFavorites.push(sid);
      return { body: { sid } };
    });
    backend.on("delete", `favorites/${sid}`, () => {
      savedFavorites = savedFavorites.filter((favorite) => favorite !== sid);
      return { body: { sid } };
    });
  }
});

async function open2330(): Promise<void> {
  renderApp("/market/2330");
  await screen.findByRole("heading", { level: 1, name: "台積電" });
  await waitFor(() => expect(backend.requestsTo("get", "favorites")).toHaveLength(1));
}

function getIconPath(icon: ReactElement): string | null {
  const holder = document.createElement("div");
  holder.innerHTML = renderToStaticMarkup(icon);
  return holder.querySelector("path")?.getAttribute("d") ?? null;
}

const FILLED_HEART_PATH = getIconPath(<IconHeartFill />);
const EMPTY_HEART_PATH = getIconPath(<IconHeart />);

/**
 * The heart button, after checking that it draws the icon that goes with its name:
 * the page picks the name and the icon separately.
 */
function getHeart(isFilled: boolean, { hidden = false } = {}): HTMLElement {
  const button = screen.getByRole("button", {
    name: isFilled ? "取消關注" : "加入關注",
    hidden,
  });
  expect(button.querySelector("path")?.getAttribute("d")).toBe(
    isFilled ? FILLED_HEART_PATH : EMPTY_HEART_PATH,
  );
  return button;
}

const filledHeart = (): HTMLElement => getHeart(true);
const emptyHeart = (): HTMLElement => getHeart(false);

async function openFavoritesTab(): Promise<void> {
  await user.click(await screen.findByRole("link", { name: "市場" }));
  await user.click(await screen.findByRole("tab", { name: "關注" }));
}

const getListedNames = (): string[] =>
  screen
    .queryAllByRole("button", { name: /^\D+\d{4}/u })
    .map((row) => row.querySelector("strong")?.textContent ?? "");

test("[FAV-R1.1] fills the heart at once and lists the new favorite", async () => {
  savedFavorites = ["2317"];
  let finishSaving: () => void = () => {};
  backend.on(
    "post",
    "favorites/2330",
    () =>
      new Promise((resolve) => {
        finishSaving = () => {
          savedFavorites.push("2330");
          resolve({ body: { sid: "2330" } });
        };
      }),
  );
  await open2330();

  await user.click(emptyHeart());
  // Before the backend has stored it.
  expect(filledHeart()).toBeInTheDocument();
  act(() => finishSaving());
  await openFavoritesTab();

  expect(await screen.findByRole("button", { name: /^台積電2330/u })).toBeVisible();
});

test("[FAV-R1.2] empties the heart at once without a confirmation", async () => {
  savedFavorites = ["2330", "2317"];
  backend.on("delete", "favorites/2330", () => new Promise(() => {}));
  await open2330();

  await user.click(filledHeart());

  expect(emptyHeart()).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await openFavoritesTab();
  expect(await screen.findByRole("button", { name: /^鴻海2317/u })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^台積電2330/u }),
  ).not.toBeInTheDocument();
});

test("[FAV-R1.3] leaves the heart out when the favorites fail to load", async () => {
  savedFavorites = ["2330"];
  backend.on("get", "favorites", "network-error");
  // Main shows the page once every startup read has answered.
  await open2330();

  expect(screen.queryByRole("button", { name: /關注/u })).not.toBeInTheDocument();
});

test("[FAV-R2.1] shows the plan upsell and empties the heart past the quota", async () => {
  savedFavorites = [
    "1101",
    "1102",
    "1103",
    "1104",
    "1105",
    "1216",
    "1301",
    "1303",
    "2002",
    "2412",
  ];
  backend.on("post", "favorites/2330", {
    status: 402,
    body: {
      code: "QUOTA_EXCEEDED",
      resource: "favorites",
      message: "Free 方案最多只能關注 10 檔股票。",
    },
  });
  await open2330();

  await user.click(emptyHeart());

  const upsell = await screen.findByRole("dialog", {
    name: "關注的股票已達 Free 上限",
  });
  // The open modal hides the page behind it from the accessibility tree.
  expect(getHeart(false, { hidden: true })).toBeInTheDocument();
  await user.click(within(upsell).getByRole("button", { name: "稍後再說" }));
  await openFavoritesTab();
  expect(getByCombinedText("關注檔數10")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: /^台積電2330/u }),
  ).not.toBeInTheDocument();
});

test("[FAV-R2.2] empties the heart again when the backend cannot be reached", async () => {
  savedFavorites = ["2317"];
  backend.on("post", "favorites/2330", "network-error");
  await open2330();

  await user.click(emptyHeart());
  await waitFor(() => expect(emptyHeart()).toBeInTheDocument());

  backend.on("post", "favorites/2330", () => {
    throw new Error("The page sent the favorite again");
  });
  await reloadApp();
  await screen.findByRole("heading", { level: 1, name: "台積電" });
  await waitFor(() => expect(backend.requestsTo("get", "favorites")).toHaveLength(2));
  expect(emptyHeart()).toBeInTheDocument();
});

test("[FAV-R2.3] fills the heart again when the backend cannot be reached", async () => {
  savedFavorites = ["2330"];
  backend.on("delete", "favorites/2330", "network-error");
  await open2330();

  await user.click(filledHeart());
  await waitFor(() => expect(filledHeart()).toBeInTheDocument());

  backend.on("delete", "favorites/2330", () => {
    throw new Error("The page sent the removal again");
  });
  await reloadApp();
  await screen.findByRole("heading", { level: 1, name: "台積電" });
  await waitFor(() => expect(backend.requestsTo("get", "favorites")).toHaveLength(2));
  expect(filledHeart()).toBeInTheDocument();
});

test("[FAV-R3.1] fills the heart without the upsell on a page that missed the add", async () => {
  savedFavorites = [
    "1101",
    "1102",
    "1103",
    "1104",
    "1105",
    "1216",
    "1301",
    "1303",
    "2412",
  ];
  await open2330();
  // Another tab adds 2330, which fills the quota; this page still shows it empty.
  savedFavorites.push("2330");

  await user.click(emptyHeart());

  expect(filledHeart()).toBeInTheDocument();
  await waitFor(() =>
    expect(backend.requestsTo("post", "favorites/2330")).toHaveLength(1),
  );
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(filledHeart()).toBeInTheDocument();
  await reloadApp();
  await openFavoritesTab();
  expect(await screen.findAllByRole("button", { name: /^台積電2330/u })).toHaveLength(
    1,
  );
});

async function showFavorites(...sids: string[]): Promise<void> {
  savedFavorites = sids;
  renderApp("/market");
  await user.click(await screen.findByRole("tab", { name: "關注" }));
  await waitFor(() => expect(getListedNames()).toHaveLength(sids.length));
}

async function search(text: string): Promise<void> {
  await user.type(screen.getByRole("textbox", { name: "搜尋股票" }), text);
}

test("[FAV-R6.1] finds favorites by name", async () => {
  await showFavorites("2330", "2317", "1301");
  await search("台");
  expect(getListedNames().sort()).toEqual(["台塑", "台積電"].sort());
});

test("[FAV-R6.2] finds favorites by stock ID", async () => {
  await showFavorites("2330", "2317", "1301");
  await search("23");
  expect(getListedNames().sort()).toEqual(["台積電", "鴻海"].sort());
});

test("[FAV-R7.2] clears the search", async () => {
  await showFavorites("2330", "2317", "1301");
  await search("9999");
  expect(getListedNames()).toEqual([]);

  // The button in the list's place, not the search box's clear icon.
  const list = screen.getByRole("region", { name: "關注" });
  await user.click(within(list).getByRole("button", { name: "清除搜尋" }));

  expect(screen.getByRole("textbox", { name: "搜尋股票" })).toHaveValue("");
  expect(getListedNames().sort()).toEqual(["台塑", "台積電", "鴻海"].sort());
});

test("[FAV-R9.1] counts every favorite while searching", async () => {
  Object.assign(quotes, {
    "2330": quote("2330", 1010, 10),
    "2317": quote("2317", 105, 5),
    "1301": quote("1301", 48, -2),
    "2412": quote("2412", 100, 0),
    "3008": quote("3008", 0, 0, 0),
  });
  await showFavorites("2330", "2317", "1301", "2412", "3008");
  await search("2412");

  expect(getListedNames()).toEqual(["中華電"]);
  expect(getByCombinedText("關注檔數5")).toBeVisible();
  expect(getByCombinedText("今日上漲2")).toBeVisible();
  expect(getByCombinedText("今日下跌1")).toBeVisible();
});

test("[FAV-R9.2] leaves a delisted favorite out of the day's counts", async () => {
  Object.assign(quotes, {
    "2330": quote("2330", 1010, 5),
    "2888": { ...quote("2888", 11.8, 1), is_delisted: true },
  });
  await showFavorites("2330", "2888");

  expect(getByCombinedText("關注檔數2")).toBeVisible();
  expect(getByCombinedText("今日上漲1")).toBeVisible();
  expect(getByCombinedText("今日下跌0")).toBeVisible();
});

test("[FAV-R11.1] fetches new prices when the tab opens", async () => {
  quotes["2330"] = quote("2330", 1000, 0);
  await showFavorites("2330");
  const row = (): HTMLElement => screen.getByRole("button", { name: /^台積電2330/u });
  await waitFor(() => expect(row()).toHaveTextContent("1,000"));
  await user.click(screen.getByRole("tab", { name: "持股" }));

  quotes["2330"] = quote("2330", 1010, 10);
  await user.click(screen.getByRole("tab", { name: "關注" }));

  await waitFor(() => expect(row()).toHaveTextContent("1,010"));
});

test("[FAV-R13.1] offers a stock search when there are no favorites", async () => {
  await showFavorites();

  const list = screen.getByRole("region", { name: "關注" });
  expect(within(list).getByRole("button", { name: "搜尋股票" })).toBeVisible();
  expect(within(list).getAllByRole("button")).toHaveLength(1);
  expect(getByCombinedText("關注檔數0")).toBeVisible();
  expect(getByCombinedText("今日上漲0")).toBeVisible();
  expect(getByCombinedText("今日下跌0")).toBeVisible();
});

test("[FAV-R13.2] opens the search window in the wide layout", async () => {
  await showFavorites();

  const list = screen.getByRole("region", { name: "關注" });
  await user.click(within(list).getByRole("button", { name: "搜尋股票" }));

  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("combobox")).toHaveFocus();
  expect(getCurrentPath()).toBe("/market");
});

test("[FAV-R13.3] opens the search page on a phone", async () => {
  mockViewport(PHONE_PORTRAIT);
  await showFavorites();

  const list = screen.getByRole("region", { name: "關注" });
  await user.click(within(list).getByRole("button", { name: "搜尋股票" }));
  await waitFor(() => expect(getCurrentPath()).toBe("/search"));
  expect(await screen.findByText("搜尋台股")).toBeVisible();
  expect(screen.getByRole("combobox")).toHaveFocus();
  expect(screen.queryByRole("dialog")).toBeNull();
});

/**
 * Opens the 持股 tab of a user who holds 2330, where the market page's content is
 * `contentWidth` wide at a root font size of `rootFontSize`. jsdom has no layout, so
 * the test sets the width the page measures.
 */
async function showHoldingsAtWidth(
  contentWidth: number,
  rootFontSize = 16,
): Promise<void> {
  backend.on("get", "trade-records", {
    body: {
      last_revision: 1,
      updates: [
        {
          id: 1,
          deal_time: "2026-01-02",
          sid: "2330",
          company_name: "台積電",
          deal_price: 500,
          deal_quantity: 1000,
          handling_fee: 0,
        },
      ],
      deletes: [],
      is_full_snapshot: true,
    },
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(contentWidth);
  document.documentElement.style.fontSize = `${rootFontSize}px`;
  onTestFinished(() => {
    document.documentElement.style.fontSize = "";
  });
  renderApp("/market");
  await screen.findByRole("tab", { name: "持股", selected: true });
  await screen.findByText("台積電");
}

const sortMenu = (): HTMLElement | null =>
  screen.queryByRole("combobox", { name: "排序股票" });

function expectTable(): void {
  const headers = within(screen.getByRole("table")).getAllByRole("columnheader");
  expect(headers.map((header) => header.textContent)).toEqual([
    "股票",
    "價格／漲跌",
    "庫存",
    "市值",
    "年化報酬率",
  ]);
  expect(sortMenu()).not.toBeInTheDocument();
}

function expectTwoLineRows(): void {
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^台積電2330/u })).toBeVisible();
  expect(sortMenu()).toBeVisible();
}

// The browser's layout decides how wide a window leaves the content, which
// tests/manual/favorites.md checks; these tests check what the page does with it.
test("[FAV-R14.1] lists the holdings in a table when the content is 576px wide", async () => {
  await showHoldingsAtWidth(576);
  expectTable();
});

test("[FAV-R14.2] lists the holdings in two-line rows below 576px", async () => {
  await showHoldingsAtWidth(575);
  expectTwoLineRows();
});

test("[FAV-R14.3] needs a wider page for the table when the text is larger", async () => {
  // 36rem at a 24px root font size is 864px.
  await showHoldingsAtWidth(863, 24);
  expectTwoLineRows();
});

test("lists the holdings in a table once the content fits the enlarged text", async () => {
  await showHoldingsAtWidth(864, 24);
  expectTable();
});

test("[FAV-R14.4] lists the holdings in a table once the text returns to the default size", async () => {
  // jsdom has no layout, so this ResizeObserver measures an element's width itself:
  // an inline width in rem follows the root font size, any other is clientWidth, padding
  // included. Like a browser's, it reports only the observed elements whose width changed.
  const measure = (target: Element): number => {
    const width = target instanceof HTMLElement ? target.style.width : "";
    if (!width.endsWith("rem")) return target.clientWidth;
    const rootFontSize = getComputedStyle(document.documentElement).fontSize;
    return Number.parseFloat(width) * Number.parseFloat(rootFontSize);
  };
  const reportResizes: (() => void)[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly widths = new Map<Element, number>();

      public constructor(callback: ConstructorParameters<typeof ResizeObserver>[0]) {
        reportResizes.push(() => {
          const entries = [...this.widths]
            .filter(([target, width]) => measure(target) !== width)
            .map(([target]) => {
              this.widths.set(target, measure(target));
              return { target, contentRect: { width: measure(target) } };
            });
          if (entries.length > 0) {
            callback(
              entries as unknown as ResizeObserverEntry[],
              this as unknown as ResizeObserver,
            );
          }
        });
      }
      public observe(target: Element): void {
        this.widths.set(target, measure(target));
      }
      public unobserve(): void {}
      public disconnect(): void {}
    },
  );
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  // 36rem at a 24px root font size is 864px, and at 16px is 576px.
  await showHoldingsAtWidth(863, 24);
  expectTwoLineRows();

  act(() => {
    document.documentElement.style.fontSize = "16px";
    for (const reportResize of reportResizes) reportResize();
  });
  expectTable();
});

test("[FAV-R15.1] keeps listing a favorite after it is delisted", async () => {
  quotes["2888"] = { ...quote("2888", 11.8, 0.1), is_delisted: true };
  await showFavorites("2330", "2888");

  const row = screen.getByRole("button", { name: /^新光金2888/u });
  await waitFor(() => expect(within(row).getByText("已下市")).toBeVisible());
  expect(within(row).getByText("11.8")).toBeVisible();
  expect(getByCombinedText("關注檔數2")).toBeVisible();
});

test("[FAV-R15.3] shows the plan upsell when the favorites with a delisted one fill the quota", async () => {
  savedFavorites = [
    "1101",
    "1102",
    "1103",
    "1104",
    "1105",
    "1216",
    "1301",
    "1303",
    "2412",
    "2888",
  ];
  quotes["2888"] = { ...quote("2888", 11.8, 0.1), is_delisted: true };
  // The backend counts 2888 toward the quota, which is full.
  backend.on("post", "favorites/2330", {
    status: 402,
    body: {
      code: "QUOTA_EXCEEDED",
      resource: "favorites",
      message: "Free 方案最多只能關注 10 檔股票。",
    },
  });
  await open2330();

  await user.click(emptyHeart());

  expect(
    await screen.findByRole("dialog", { name: "關注的股票已達 Free 上限" }),
  ).toBeVisible();
  // The open modal hides the page behind it from the accessibility tree.
  expect(getHeart(false, { hidden: true })).toBeInTheDocument();
});

import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { PieSeriesOption } from "echarts";
import { beforeEach, expect, test, vi } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import { createRecord } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { STANDARD_ACCOUNT } from "../../../testing/account";
import {
  makeDelistedQuote,
  makeQuote,
  renderAppWithRecords,
  SID_TO_COMPANY_NAME,
  waitForMainToLoad,
} from "../../../testing/accountRecords";
import { getChartOption } from "../../../testing/chart";
import { getByCombinedText } from "../../../testing/combinedText";
import { advanceFakeTime } from "../../../testing/fakeTime";
import { holdAnswer } from "../../../testing/fetch";
import { chooseStock, field, findSidebar } from "../../../testing/recordPages";
import { getCurrentPath } from "../../../testing/router";
import { DESKTOP, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { CashDividendRecord, TradeRecord } from "../../../types";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

let nextRecordId = 1;

/** A sell has negative shares. */
function trade(
  dealTime: string,
  sid: string,
  price: number,
  shares: number,
): TradeRecord {
  return {
    id: nextRecordId++,
    sid,
    company_name: SID_TO_COMPANY_NAME[sid],
    deal_time: dealTime,
    deal_price: price,
    deal_quantity: shares,
    handling_fee: 0,
  };
}

const holdingsList = (): HTMLElement => screen.getByRole("region", { name: "持股" });

const holdingRows = (): string[] =>
  within(holdingsList())
    .queryAllByRole("button", { name: /^\D+\d{4}/u })
    .map((button) => button.textContent ?? "");

const holdingRow = (sid: string): HTMLElement =>
  within(holdingsList()).getByRole("button", { name: new RegExp(`^\\S+?${sid}`, "u") });

/**
 * DollarSign draws its 「$」 in CSS, which tests do not load, so the 「$」 is checked
 * as the DollarSign element right before the number.
 */
function expectDollars(label: string, amount: string, container?: HTMLElement): void {
  const labelled = getByCombinedText(`${label}${amount}`, container);
  const dollarSign = labelled.querySelector(`.${dollarSignStyles.main}`);
  expect(dollarSign).toBeEmptyDOMElement();
  expect(dollarSign?.nextSibling?.textContent).toBe(amount);
}

/** The 「投資組合」 card of the dashboard, which has no accessible name. */
function portfolioCard(): HTMLElement {
  const card = screen.getByText("投資組合").parentElement;
  if (!card) throw new Error("「投資組合」 has no card around it");
  return card;
}

test("[HOLD-R1.1] lists a stock with shares left after a partial sell", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-02-01", "2330", 110, 500),
      trade("2024-03-01", "2330", 120, -400),
    ],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();

  expect(holdingRows()).toHaveLength(1);
  expect(holdingRow("2330")).toHaveTextContent("庫存 1.1 張");
});

test("[HOLD-R1.2] leaves out a stock whose shares are all sold", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-02-01", "2330", 110, -1000),
    ],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();

  expect(holdingRows()).toEqual([]);
  expect(getByCombinedText("持股檔數0")).toBeInTheDocument();
});

test("keeps the holdings on screen while a trade record is being saved", async () => {
  const { backend } = renderAppWithRecords("/market", {
    viewport: DESKTOP,
    tradeRecords: [trade("2024-01-02", "2330", 100, 1000)],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();
  const answerSave = holdAnswer(backend, "post", "trade-records");
  let saving: Promise<unknown> = Promise.resolve();
  act(() => {
    saving = store.dispatch(
      createRecord({
        sid: "2317",
        deal_time: "2024-02-01",
        deal_price: 100,
        deal_quantity: 1000,
        handling_fee: 0,
      }),
    );
  });
  await waitFor(() =>
    expect(backend.requestsTo("post", "trade-records")).toHaveLength(1),
  );
  expect(holdingRows()).toHaveLength(1);

  await answerSave("network-error");
  await act(() => saving);
});

test("[HOLD-R1.4] leaves out a stock bought back after selling beyond the inventory", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-02-01", "2330", 110, -1500),
      trade("2024-03-01", "2330", 105, 500),
    ],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();

  expect(holdingRows()).toEqual([]);
  expect(getByCombinedText("持股檔數0")).toBeInTheDocument();
});

test("[HOLD-R1.3] leaves out a stock with only a cash dividend", async () => {
  const dividend: CashDividendRecord = {
    id: 1,
    sid: "2330",
    company_name: "台積電",
    deal_time: "2024-07-01",
    cash_dividend: 5000,
  };
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    cashDividendRecords: [dividend],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();
  // The cash dividends load beside the holdings, so the list is checked once they are in.
  await waitFor(() => expect(store.getState().cashDividend.hasLoaded).toBe(true));

  expect(holdingRows()).toEqual([]);
});

test("[HOLD-R4.1] values a holding at its price", async () => {
  renderAppWithRecords("/market/holding/2330", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();

  await waitFor(() => expectDollars("市值", "300,000"));
});

test("[HOLD-R4.2] shows -- for the market value of a holding without a price", async () => {
  // A price of 0 counts as no price yet (FAV-R10).
  renderAppWithRecords("/market/holding/2330", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 0) },
  });
  await waitForMainToLoad();

  await waitFor(() => expect(getByCombinedText("市值--")).toBeVisible());
});

test("[HOLD-R4.3] values a delisted holding at its last price", async () => {
  renderAppWithRecords("/market/holding/2888", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [trade("2024-01-02", "2888", 10, 1000)],
    quotes: { "2888": makeDelistedQuote("2888", 11.8, 0.1) },
  });
  await waitForMainToLoad();

  await waitFor(() => expectDollars("市值", "11,800"));
});

test("[MKT-R25.4] shows 已下市 in place of a delisted holding's change", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [trade("2024-01-02", "2888", 10, 1000)],
    quotes: { "2888": makeDelistedQuote("2888", 11.8, 0.1) },
  });
  await waitForMainToLoad();

  await waitFor(() =>
    expect(within(holdingRow("2888")).getByText("已下市")).toBeVisible(),
  );
  expect(within(holdingRow("2888")).getByText("11.8")).toBeVisible();
});

test("[HOLD-R5.1] shows a new price after the refresh interval", async () => {
  // Only the refresh's interval: IndexedDB and the requests run on the other timers.
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const { records } = renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    account: STANDARD_ACCOUNT,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForMainToLoad();
  expect(holdingRow("2330")).toHaveTextContent("600");

  records.quotes["2330"] = makeQuote("2330", 610, 16);
  await advanceFakeTime(30_000);

  await waitFor(() => expect(holdingRow("2330")).toHaveTextContent("610"));
});

test("[HOLD-R5.3] shows the price of a stock just bought without waiting", async () => {
  const { backend } = renderAppWithRecords("/market", {
    viewport: DESKTOP,
    quotes: { "2002": makeQuote("2002", 19.08, -0.07) },
  });
  await waitForMainToLoad();

  await user.click(within(await findSidebar()).getByRole("button", { name: "新增" }));
  await chooseStock(user, "2002");
  await user.click(screen.getByRole("tab", { name: "股" }));
  await user.type(field("成交股數"), "1000");
  await user.type(field("成交單價"), "20");
  const sentBefore = backend.requestsTo("get", "market/current-stock-info").length;
  await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));

  await waitFor(() => expect(holdingRow("2002")).toHaveTextContent("19.08"));
  expect(
    backend
      .requestsTo("get", "market/current-stock-info")
      .slice(sentBefore)
      .some((request) => request.query.get("sids")?.split(",").includes("2002")),
  ).toBe(true);
});

test("[HOLD-R7.1] counts the holdings that went up and down today", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-01-02", "2002", 30, 1000),
      trade("2024-01-02", "2317", 100, 1000),
    ],
    quotes: {
      "2330": makeQuote("2330", 600, 5),
      "2002": makeQuote("2002", 19.08, -0.1),
      "2317": makeQuote("2317", 252, 0),
    },
  });
  await waitForMainToLoad();

  expect(getByCombinedText("持股檔數3")).toBeInTheDocument();
  expect(getByCombinedText("今日上漲1")).toBeInTheDocument();
  expect(getByCombinedText("今日下跌1")).toBeInTheDocument();
});

test("[HOLD-R7.2] keeps the counts while searching and leaves out an unpriced holding", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-01-02", "2002", 30, 1000),
      trade("2024-01-02", "2317", 100, 1000),
    ],
    quotes: {
      "2330": makeQuote("2330", 600, 5),
      "2002": makeQuote("2002", 19.08, -0.1),
      "2317": makeQuote("2317", 0),
    },
  });
  await waitForMainToLoad();

  await user.type(screen.getByRole("textbox", { name: "搜尋股票" }), "2330");

  await waitFor(() => expect(holdingRows()).toHaveLength(1));
  expect(holdingRow("2330")).toBeInTheDocument();
  expect(getByCombinedText("持股檔數3")).toBeInTheDocument();
  expect(getByCombinedText("今日上漲1")).toBeInTheDocument();
  expect(getByCombinedText("今日下跌1")).toBeInTheDocument();
});

test("[HOLD-R7.3] leaves a delisted holding out of the day's counts", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-01-02", "2888", 10, 1000),
    ],
    quotes: {
      "2330": makeQuote("2330", 600, 5),
      "2888": makeDelistedQuote("2888", 11.8, 0.1),
    },
  });
  await waitForMainToLoad();

  expect(getByCombinedText("持股檔數2")).toBeInTheDocument();
  expect(getByCombinedText("今日上漲1")).toBeInTheDocument();
  expect(getByCombinedText("今日下跌0")).toBeInTheDocument();
});

test("[HOLD-R8.1] offers a new trade record when every stock is sold", async () => {
  renderAppWithRecords("/market", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-02-01", "2330", 110, -1000),
    ],
  });
  await waitForMainToLoad();

  expect(holdingRows()).toEqual([]);
  expect(
    within(holdingsList()).getByRole("button", { name: "新增交易紀錄" }),
  ).toBeInTheDocument();
  expect(within(holdingsList()).getAllByRole("button")).toHaveLength(1);
});

test("[HOLD-R8.2] opens a new trade record from the empty holdings", async () => {
  renderAppWithRecords("/market", { viewport: PHONE_PORTRAIT });
  await waitForMainToLoad();

  await user.click(
    within(holdingsList()).getByRole("button", { name: "新增交易紀錄" }),
  );

  expect(getCurrentPath()).toBe("/records/trade/new");
  expect(screen.getByRole("heading", { name: "新增交易紀錄" })).toBeInTheDocument();
});

test("focuses the stock field during the click that opens the wide edit page", async () => {
  // iOS leaves the keyboard closed for a field that takes focus after the click.
  renderAppWithRecords("/market", { viewport: DESKTOP });
  await waitForMainToLoad();
  const button = within(holdingsList()).getByRole("button", { name: "新增交易紀錄" });

  act(() => {
    button.click();

    // Checked before `act` ends, which renders what React left for after the click.
    expect(field("股票")).toHaveFocus();
    expect(getCurrentPath()).toBe("/records/trade/new");
  });
});

test("[HOLD-R9.1] shares the market value between two holdings", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 500),
      trade("2024-01-02", "0050", 90, 1000),
    ],
    quotes: { "2330": makeQuote("2330", 600, 6), "0050": makeQuote("0050", 100, 1) },
  });
  await waitForMainToLoad();

  expectDollars("目前市值", "400,000", portfolioCard());
  const [series] = getChartOption(portfolioCard()).series as PieSeriesOption[];
  expect(series.data).toEqual([
    { name: "2330", value: 300_000 },
    { name: "0050", value: 100_000 },
  ]);
});

test("[HOLD-R9.6] rounds the market value and the share in the portfolio's tooltip", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [
      trade("2024-01-02", "2330", 45, 333),
      trade("2024-01-02", "0050", 90, 1000),
    ],
    quotes: { "2330": makeQuote("2330", 45.35), "0050": makeQuote("0050", 90) },
  });
  await waitForMainToLoad();

  const { series, tooltip } = getChartOption(portfolioCard());
  const blocks = (series as PieSeriesOption[])[0].data as { name: string }[];
  const { formatter } = tooltip as { formatter: (params: unknown) => string };
  expect(formatter(blocks.find(({ name }) => name === "2330"))).toBe(
    "2330<br/>市值: $15,102<br/>占比: 14.37%",
  );
});

test("[HOLD-R9.2] shows -- and no blocks when no holding has a price", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 0) },
  });
  await waitForMainToLoad();

  expect(getByCombinedText("目前市值--", portfolioCard())).toBeVisible();
  expect(within(portfolioCard()).queryByTestId("chart")).not.toBeInTheDocument();
});

test("[HOLD-R9.4] adds up only the holdings that have a price", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 500),
      trade("2024-01-02", "2317", 90, 1000),
    ],
    quotes: { "2330": makeQuote("2330", 600, 6), "2317": makeQuote("2317", 0) },
  });
  await waitForMainToLoad();

  expectDollars("目前市值", "300,000", portfolioCard());
  const [series] = getChartOption(portfolioCard()).series as PieSeriesOption[];
  expect(series.data).toEqual([{ name: "2330", value: 300_000 }]);
});

test("[HOLD-R9.3] leaves out the portfolio when every stock is sold", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 1000),
      trade("2024-02-01", "2330", 110, -1000),
    ],
  });
  await waitForMainToLoad();

  expect(screen.getByText("投入金額")).toBeVisible();
  expect(screen.getByText("年化報酬率")).toBeVisible();
  expect(screen.queryByText("投資組合")).not.toBeInTheDocument();
});

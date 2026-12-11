import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { PieSeriesOption } from "echarts";
import { afterEach, expect, test, vi } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import { store } from "../../../redux/store";
import {
  COMPANY_NAMES,
  makeQuote,
  renderAppWithRecords,
  STANDARD_ACCOUNT,
} from "../../../testing/accountRecords";
import { getChartOption } from "../../../testing/chart";
import { getCurrentPath } from "../../../testing/router";
import { DESKTOP, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { CashDividendRecord, TradeRecord } from "../../../types";

const user = userEvent.setup();

let nextRecordId = 1;

/** A trade record as `('交易日期', '證券代號', 成交單價, 成交股數)`; a sell has negative shares. */
function trade(
  dealTime: string,
  sid: string,
  price: number,
  shares: number,
): TradeRecord {
  return {
    id: nextRecordId++,
    sid,
    company_name: COMPANY_NAMES[sid],
    deal_time: dealTime,
    deal_price: price,
    deal_quantity: shares,
    handling_fee: 0,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

/** Waits until the app has loaded the account's records and the holdings' prices. */
async function waitForHoldings(): Promise<void> {
  await waitFor(() => {
    const { tradeRecord, cashDividend, stockInfo } = store.getState();
    expect(tradeRecord.hasLoaded && cashDividend.hasLoaded).toBe(true);
    expect(stockInfo.holdingPriceStatus).not.toBe("loading");
  });
}

const holdingsList = (): HTMLElement => screen.getByRole("region", { name: "持股" });

/** The stock rows of the 「持股」 tab, each as its accessible name. */
const holdingRows = (): string[] =>
  within(holdingsList())
    .queryAllByRole("button")
    .flatMap((button) => button.getAttribute("aria-label") ?? []);

const holdingRow = (sid: string): HTMLElement =>
  within(holdingsList()).getByRole("button", {
    name: new RegExp(`^\\S+ ${sid}，`, "u"),
  });

/** The value of a metric above the 「持股」 tab, such as 「持股檔數」. */
const metric = (label: string): string | null =>
  screen.getByText(label, { selector: "span" }).nextElementSibling?.textContent ?? null;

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
  await waitForHoldings();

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
  await waitForHoldings();

  expect(
    screen.queryByRole("button", { name: /台積電 2330/u }),
  ).not.toBeInTheDocument();
  expect(metric("持股檔數")).toBe("0");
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
  await waitForHoldings();

  expect(
    screen.queryByRole("button", { name: /台積電 2330/u }),
  ).not.toBeInTheDocument();
  expect(metric("持股檔數")).toBe("0");
});

// DollarSign draws its 「$」 in CSS, which tests do not load, so the 「$」 is checked
// as the DollarSign element right before the number.
function expectSummaryDollars(label: string, amount: string): void {
  const value = screen.getByText(label).nextElementSibling;
  expect(value?.firstElementChild).toHaveClass(dollarSignStyles.main);
  expect(value?.textContent).toBe(amount);
}

test("[HOLD-R4.1] values a holding at its price", async () => {
  renderAppWithRecords("/market/holding/2330", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 600, 6) },
  });
  await waitForHoldings();

  await waitFor(() => expectSummaryDollars("市值", "300,000"));
});

test("[HOLD-R4.2] values a holding without a price at 0", async () => {
  renderAppWithRecords("/market/holding/2330", {
    viewport: PHONE_PORTRAIT,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 0) },
  });
  await waitForHoldings();

  await waitFor(() => expectSummaryDollars("市值", "0"));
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
  await waitForHoldings();
  await waitFor(() => expect(holdingRow("2330")).toHaveTextContent("600"));

  records.quotes["2330"] = makeQuote("2330", 610, 16);
  act(() => {
    vi.advanceTimersByTime(30_000);
  });

  await waitFor(() => expect(holdingRow("2330")).toHaveTextContent("610"));
});

test("[HOLD-R5.3] shows the price of a stock just bought without waiting", async () => {
  const { backend } = renderAppWithRecords("/market", {
    viewport: DESKTOP,
    quotes: { "2002": makeQuote("2002", 19.08, -0.07) },
  });
  await waitForHoldings();

  await user.click(
    within(await screen.findByRole("navigation", { name: "主選單" })).getByRole(
      "button",
      { name: "新增" },
    ),
  );
  await user.type(screen.getByRole("combobox"), "2002");
  await user.click(await screen.findByRole("option", { name: /中鋼/u }));
  await user.click(screen.getByRole("tab", { name: "股" }));
  await user.type(
    screen.getByLabelText("成交股數", { selector: "input" }) as HTMLElement,
    "1000",
  );
  await user.type(
    screen.getByLabelText("成交單價", { selector: "input" }) as HTMLElement,
    "20",
  );
  const quoteRequestsBefore = backend.requestsTo("get", "market/current-stock-info");
  const sentBefore = quoteRequestsBefore.length;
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
  await waitForHoldings();

  expect(metric("持股檔數")).toBe("3");
  expect(metric("今日上漲")).toBe("1");
  expect(metric("今日下跌")).toBe("1");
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
  await waitForHoldings();

  await user.type(screen.getByRole("textbox", { name: "搜尋股票" }), "2330");

  await waitFor(() => expect(holdingRows()).toHaveLength(1));
  expect(holdingRow("2330")).toBeInTheDocument();
  expect(metric("持股檔數")).toBe("3");
  expect(metric("今日上漲")).toBe("1");
  expect(metric("今日下跌")).toBe("1");
});

const SOLD_OUT = [
  trade("2024-01-02", "2330", 100, 1000),
  trade("2024-02-01", "2330", 110, -1000),
];

test("[HOLD-R8.1] offers to add or view records when every stock is sold", async () => {
  renderAppWithRecords("/market", { viewport: PHONE_PORTRAIT, tradeRecords: SOLD_OUT });
  await waitForHoldings();

  expect(holdingRows()).toEqual([]);
  expect(
    within(holdingsList()).getByRole("button", { name: "新增交易紀錄" }),
  ).toBeInTheDocument();
  expect(
    within(holdingsList()).getByRole("button", { name: "查看交易紀錄" }),
  ).toBeInTheDocument();
});

test("[HOLD-R8.2] opens a new trade record from the empty holdings", async () => {
  renderAppWithRecords("/market", { viewport: PHONE_PORTRAIT });
  await waitForHoldings();

  await user.click(
    within(holdingsList()).getByRole("button", { name: "新增交易紀錄" }),
  );

  expect(getCurrentPath()).toBe("/records/trade/new");
  expect(screen.getByRole("heading", { name: "新增交易紀錄" })).toBeInTheDocument();
});

test("[HOLD-R8.3] opens the records from the empty holdings", async () => {
  renderAppWithRecords("/market", { viewport: PHONE_PORTRAIT });
  await waitForHoldings();

  await user.click(
    within(holdingsList()).getByRole("button", { name: "查看交易紀錄" }),
  );

  expect(getCurrentPath()).toBe("/records");
});

/** The 「投資組合」 card of the dashboard. */
const portfolioCard = (): HTMLElement =>
  screen.getByText("投資組合").parentElement as HTMLElement;

test("[HOLD-R9.1] shares the market value between two holdings", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [
      trade("2024-01-02", "2330", 100, 500),
      trade("2024-01-02", "0050", 90, 1000),
    ],
    quotes: { "2330": makeQuote("2330", 600, 6), "0050": makeQuote("0050", 100, 1) },
  });
  await waitForHoldings();

  await waitFor(() =>
    expect(
      within(portfolioCard()).getByText("目前市值").nextElementSibling,
    ).toHaveTextContent("400,000"),
  );
  const [series] = getChartOption(portfolioCard()).series as PieSeriesOption[];
  expect(series.data).toEqual([
    { name: "2330", value: 300_000 },
    { name: "0050", value: 100_000 },
  ]);
});

test("[HOLD-R9.2] draws no pie without a price", async () => {
  renderAppWithRecords("/", {
    viewport: DESKTOP,
    tradeRecords: [trade("2024-01-02", "2330", 100, 500)],
    quotes: { "2330": makeQuote("2330", 0) },
  });
  await waitForHoldings();

  const value = within(portfolioCard()).getByText("目前市值").nextElementSibling;
  expect(value?.firstElementChild).toHaveClass(dollarSignStyles.main);
  expect(value?.textContent).toBe("0");
  expect(within(portfolioCard()).queryByTestId("chart")).not.toBeInTheDocument();
});

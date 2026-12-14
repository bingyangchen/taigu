import { screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, expect, test } from "vitest";

import LocalDatabase from "../../storage/localDatabase";
import { TEST_ACCOUNT } from "../../testing/account";
import {
  type AccountRecords,
  makeQuote,
  renderAppWithRecords,
} from "../../testing/accountRecords";
import type { FetchStub } from "../../testing/fetch";
import {
  chooseStock,
  field,
  openSidebarMenuItem,
  readDayGroups,
} from "../../testing/recordPages";
import { DESKTOP } from "../../testing/viewport";
import type { CashDividendRecord, TradePlan, TradeRecord } from "../../types";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

const BUY_2330: TradeRecord = {
  id: 1,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2026-03-02",
  deal_quantity: 2000,
  deal_price: 600,
  handling_fee: 1710,
};

const DIVIDEND_2330: CashDividendRecord = {
  id: 2,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2026-07-15",
  cash_dividend: 3000,
};

const PLAN_2330: TradePlan = {
  id: 3,
  sid: "2330",
  company_name: "台積電",
  plan_type: "buy",
  target_price: 900,
  target_quantity: 1000,
};

/** Leaves `records` on this device, as a sync before this visit did. */
async function storeOnDevice(records: TradeRecord[]): Promise<void> {
  await LocalDatabase.prepareForAccount(TEST_ACCOUNT.id);
  await LocalDatabase.applyTradeRecordSyncResponse({
    last_revision: records.length,
    updates: records,
    deletes: [],
    is_full_snapshot: true,
  });
}

/**
 * Opens `path` with the backend failing to send the trade records until the returned
 * function is called; the other records load. With `isStoredOnDevice`, this device
 * also holds the trade records, which still counts as a failure (REC-R29).
 */
async function openWithTradeRecordsFailing(
  path: string,
  records: AccountRecords,
  { isStoredOnDevice = false } = {},
): Promise<{ backend: FetchStub; recover: () => void }> {
  const tradeRecords = records.tradeRecords ?? [];
  if (isStoredOnDevice) await storeOnDevice(tradeRecords);
  const { backend } = renderAppWithRecords(path, { viewport: DESKTOP, ...records });
  let isDown = true;
  backend.on("get", "trade-records", () =>
    isDown
      ? { status: 500, body: {} }
      : {
          body: {
            last_revision: tradeRecords.length,
            updates: tradeRecords,
            deletes: [],
            is_full_snapshot: true,
          },
        },
  );
  return {
    backend,
    recover: () => {
      isDown = false;
    },
  };
}

const findRetryButton = (container?: HTMLElement): Promise<HTMLElement> =>
  container
    ? within(container).findByRole("button", { name: "重試" })
    : screen.findByRole("button", { name: "重試" });

test("[REC-R29.1] the records page retries the trade records", async () => {
  const { recover } = await openWithTradeRecordsFailing(
    "/records",
    { tradeRecords: [BUY_2330], cashDividendRecords: [DIVIDEND_2330] },
    { isStoredOnDevice: true },
  );

  const retry = await findRetryButton();
  expect(readDayGroups()).toEqual([]);
  expect(
    screen.queryByRole("button", { name: "新增交易紀錄" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "新增現金股利" }),
  ).not.toBeInTheDocument();

  recover();
  await user.click(retry);

  await waitFor(() =>
    expect(readDayGroups().map(({ header }) => header.slice(0, 10))).toEqual([
      "2026-07-15",
      "2026-03-02",
    ]),
  );
  expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
});

test("[REC-R29.2] the dashboard keeps only the market index card", async () => {
  await openWithTradeRecordsFailing("/", {
    tradeRecords: [BUY_2330],
    cashDividendRecords: [DIVIDEND_2330],
  });

  await findRetryButton();
  expect(screen.getByRole("heading", { name: "大盤指數" })).toBeVisible();
  expect(
    screen.queryByRole("region", { name: "記下你的第一筆交易" }),
  ).not.toBeInTheDocument();
  for (const label of [
    "投入金額",
    "投資組合",
    "年化報酬率",
    "實現損益",
    "費用與稅(-)",
  ]) {
    expect(screen.queryByText(label)).not.toBeInTheDocument();
  }
});

test("[REC-R29.3] takes the cash dividends stored on this device", async () => {
  // When the backend is late, the service worker answers with the response it stored
  // (service-worker.test.tsx), which reaches the page as any other answer does.
  renderAppWithRecords("/records", {
    viewport: DESKTOP,
    cashDividendRecords: [DIVIDEND_2330],
  });

  await waitFor(() =>
    expect(readDayGroups().map(({ header }) => header.slice(0, 10))).toEqual([
      "2026-07-15",
    ]),
  );
  expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
});

test("[REC-R29.4] the plans page needs the trade records too", async () => {
  await openWithTradeRecordsFailing("/plans", {
    tradeRecords: [BUY_2330],
    tradePlans: [PLAN_2330],
  });

  await findRetryButton();
  expect(screen.queryByRole("button", { name: /2330/u })).not.toBeInTheDocument();
});

/** How REC-R24's reminder under 成交股數 starts. */
const OVERSELL_REMINDER = "存下這筆之後";

/** REC-R23.13: the sell of 3 張 that the failed records cannot check. */
async function fillSellWithoutRecords(): Promise<HTMLElement> {
  const dialog = await openSidebarMenuItem(user, "新增交易紀錄");
  await user.click(within(dialog).getByRole("tab", { name: "賣出" }));
  await chooseStock(user, "2330");
  await user.type(field("成交股數"), "3");
  await user.type(field("成交單價"), "1040");
  return screen.getByRole("complementary", { name: "這筆紀錄的金額" });
}

test("[REC-R23.13] says the records failed in the editor's summary", async () => {
  await openWithTradeRecordsFailing(
    "/",
    { tradeRecords: [BUY_2330], quotes: { "2330": makeQuote("2330", 1040) } },
    { isStoredOnDevice: true },
  );
  await findRetryButton();

  const summary = await fillSellWithoutRecords();

  expect(summary).toHaveTextContent("應收金額");
  expect(within(summary).getByText("無法取得你的紀錄。")).toBeVisible();
  expect(await findRetryButton(summary)).toBeVisible();
  expect(within(summary).queryByText("庫存")).not.toBeInTheDocument();
  expect(field("成交股數")).not.toHaveAccessibleDescription(
    expect.stringContaining(OVERSELL_REMINDER),
  );
});

test("[REC-R23.15] retries the records from the editor", async () => {
  const { recover } = await openWithTradeRecordsFailing(
    "/",
    { tradeRecords: [BUY_2330], quotes: { "2330": makeQuote("2330", 1040) } },
    { isStoredOnDevice: true },
  );
  await findRetryButton();
  const summary = await fillSellWithoutRecords();

  recover();
  await user.click(await findRetryButton(summary));

  await waitFor(() =>
    expect(within(summary).queryByText("無法取得你的紀錄。")).not.toBeInTheDocument(),
  );
  expect(
    within(summary).queryByRole("button", { name: "重試" }),
  ).not.toBeInTheDocument();
  expect(summary).toHaveTextContent("庫存2張→變成不足 1張");
  expect(field("成交股數")).toHaveAccessibleDescription(
    expect.stringContaining(OVERSELL_REMINDER),
  );
});

test("[REC-R23.14] the dividend editor keeps the dividends it has", async () => {
  await openWithTradeRecordsFailing("/", {
    tradeRecords: [BUY_2330],
    cashDividendRecords: [DIVIDEND_2330],
  });
  await findRetryButton();

  const dialog = await openSidebarMenuItem(user, "新增現金股利");
  expect(within(dialog).queryByText("持股")).not.toBeInTheDocument();
  const summary = within(dialog).getByRole("complementary", { name: "這筆紀錄的金額" });
  expect(within(summary).getByText("無法取得你的紀錄。")).toBeVisible();
  expect(within(summary).getByRole("button", { name: "重試" })).toBeVisible();

  await chooseStock(user, "2330");
  await waitFor(() => expect(dialog).toHaveTextContent(/3,000/u));
  expect(within(summary).getByText("無法取得你的紀錄。")).toBeVisible();
  expect(within(summary).getByRole("button", { name: "重試" })).toBeVisible();
});

/** The 關注 tab's list reads its prices from a request that the favorites start. */
test("shows the favorites' prices after the 關注 tab's retry", async () => {
  const { backend } = renderAppWithRecords("/market", {
    viewport: DESKTOP,
    quotes: { "2330": makeQuote("2330", 1010) },
  });
  let isDown = true;
  backend.on("get", "favorites", () =>
    isDown ? { status: 500, body: {} } : { body: { data: ["2330"] } },
  );
  await user.click(await screen.findByRole("tab", { name: "關注" }));
  const retryButton = await findRetryButton();

  isDown = false;
  await user.click(retryButton);

  const list = await screen.findByRole("region", { name: "關注" });
  await waitFor(() => expect(within(list).getByText(/1,010/u)).toBeVisible());
});

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { store } from "../../../redux/store";
import {
  chooseStock,
  findSidebar,
  makeQuote,
  openFromSpeedDial,
  openSidebarMenuItem,
  renderAppWithRecords,
  waitForAccountRecords,
} from "../../../testing/accountRecords";
import { endRipples } from "../../../testing/animation";
import { reloadApp } from "../../../testing/appEnvironment";
import type { FetchStub } from "../../../testing/fetch";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { DESKTOP, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { CashDividendRecord, TradeRecord } from "../../../types";

const user = userEvent.setup();

/** Stops the records the account adds, as the backend does once the quota is used. */
function exceedRecordQuota(backend: FetchStub): void {
  backend.on("post", "trade-records", QUOTA_EXCEEDED);
  // Left unanswered: these tests check only that the plan page opens.
  backend.on("get", "billing/subscription", () => new Promise(() => {}));
}

const QUOTA_EXCEEDED = {
  status: 402,
  body: {
    code: "QUOTA_EXCEEDED",
    resource: "records",
    message: "Free 方案每月最多只能新增 20 筆交易紀錄與現金股利。",
  },
};

// The four records of REC-R15.1.
const buy2330: TradeRecord = {
  id: 1,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2024-03-01",
  deal_quantity: 1000,
  deal_price: 600,
  handling_fee: 855,
};
const buy2317: TradeRecord = {
  id: 2,
  sid: "2317",
  company_name: "鴻海",
  deal_time: "2024-04-01",
  deal_quantity: 200,
  deal_price: 140,
  handling_fee: 39,
};
const sell2317: TradeRecord = {
  id: 3,
  sid: "2317",
  company_name: "鴻海",
  deal_time: "2024-05-02",
  deal_quantity: -200,
  deal_price: 150,
  handling_fee: 132,
};
const dividend2330: CashDividendRecord = {
  id: 4,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2024-07-15",
  cash_dividend: 1500,
};
const SAMPLE_RECORDS = {
  tradeRecords: [buy2330, buy2317, sell2317],
  cashDividendRecords: [dividend2330],
};

const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;
const step = (title: string): HTMLElement =>
  screen.getByRole("region", { name: title });
const summaryOf = (title: string): string =>
  within(step(title)).getByRole("button", { expanded: false }).textContent ?? "";
const discardDialog = (): HTMLElement | null => screen.queryByText("捨棄變更？");

/** The day groups of the records list, with whitespace taken out of their text. */
function readDayGroups(): { date: string; rows: string[] }[] {
  const compact = (text: string | null | undefined): string =>
    (text ?? "").replace(/\s/g, "");
  // An open editor's fields are groups too.
  const dayGroups = screen
    .queryAllByRole("group")
    .filter((group) => !group.closest("[role='dialog']"));
  return dayGroups.map((group) => ({
    date: compact(within(group).getByRole("heading").textContent).slice(0, 10),
    rows: Array.from(group.querySelectorAll("[data-scroll-anchor]")).map((row) =>
      compact(row.textContent),
    ),
  }));
}

const rowTexts = (): string[] => readDayGroups().flatMap(({ rows }) => rows);

/** Opens a row's editor, which happens once its ripple ends. */
async function openRow(name: RegExp): Promise<void> {
  await user.click(screen.getByRole("button", { name }));
  endRipples();
}

/** Opens a step of the narrow edit page if it is collapsed. */
async function expandStep(title: string): Promise<void> {
  const collapsed = within(step(title)).queryByRole("button", { expanded: false });
  if (collapsed) await user.click(collapsed);
}

/** Fills the trade record of REC-R1.1: buy 1 lot of 2330 at 600 on 2024-03-01. */
async function fillTradeRecord(): Promise<void> {
  await chooseStock("2330");
  await expandStep("交易日期");
  fireEvent.change(field("交易日期"), { target: { value: "2024-03-01" } });
  await expandStep("成交");
  await user.type(field("成交股數"), "1");
  await user.type(field("成交單價"), "600");
}

/** Checks that the editor still holds what `fillTradeRecord` filled. */
function expectFilledTradeRecord(): void {
  expect(
    screen.getByRole("button", { name: /已選股票：台積電，證券代號 2330/u }),
  ).toBeInTheDocument();
  expect(field("交易日期")).toHaveValue("2024-03-01");
  expect(screen.getByRole("tab", { name: "買進", selected: true })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
  expect(field("成交股數")).toHaveValue("1");
  expect(field("成交單價")).toHaveValue("600");
}

async function openTradeRecordWindowFromSidebar(): Promise<HTMLElement> {
  await user.click(within(await findSidebar()).getByRole("button", { name: "新增" }));
  return screen.findByRole("dialog");
}

const editorWindow = (): HTMLElement | null =>
  screen
    .queryAllByRole("dialog")
    .find((dialog) => within(dialog).queryByRole("heading", { name: /交易紀錄/u })) ??
  null;

describe("adding records", () => {
  test("[REC-R1.1] adds a buy record and lists it", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForAccountRecords();

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    expect(field("費用與稅")).toHaveValue("855");
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(readDayGroups()).toEqual([
      { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
    ]);
  });

  test("[REC-R2.1] adds a cash dividend and lists it", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForAccountRecords();

    await openSidebarMenuItem("新增現金股利");
    await chooseStock("2330");
    fireEvent.change(field("入帳日期"), { target: { value: "2024-07-15" } });
    await user.type(field("入帳金額"), "1500");
    await user.click(screen.getByRole("button", { name: "新增現金股利" }));

    expect(await screen.findByText("已新增現金股利")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(readDayGroups()).toEqual([
      { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
    ]);
  });

  test("[REC-R4.1] keeps the editor open when the backend cannot be reached", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForAccountRecords();

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    backend.on("post", "trade-records", "network-error");
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(editorWindow()).toBeInTheDocument();
    expectFilledTradeRecord();
    expect(rowTexts()).toEqual([]);
  });
});

describe("quota", () => {
  test("[REC-R7.1] keeps the editor window open after the quota stops a record", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForAccountRecords();
    exceedRecordQuota(backend);

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    const upsell = await screen.findByRole("dialog", {
      name: /這個月的新增額度已用完/u,
    });
    await user.click(within(upsell).getByRole("button", { name: "稍後再說" }));

    await waitFor(() => expect(upsell).not.toBeInTheDocument());
    expect(editorWindow()).toBeInTheDocument();
    expectFilledTradeRecord();
    expect(rowTexts()).toEqual([]);
  });

  test("[REC-R7.2] keeps the edit page after the quota stops a record", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();
    exceedRecordQuota(backend);

    await openFromSpeedDial("新增交易紀錄");
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    const upsell = await screen.findByRole("dialog", {
      name: /這個月的新增額度已用完/u,
    });
    await user.click(within(upsell).getByRole("button", { name: "稍後再說" }));

    await waitFor(() => expect(upsell).not.toBeInTheDocument());
    expect(getCurrentPath()).toBe("/records/trade/new");
    expect(screen.getByRole("heading", { name: "新增交易紀錄" })).toBeInTheDocument();
    // The page shows one step at a time, the others as their summaries.
    expect(summaryOf("股票")).toContain("2330 台積電");
    expect(summaryOf("交易日期")).toContain("2024/3/1（五）");
    expect(
      screen.getByRole("tab", { name: "買進", selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
    expect(field("成交股數")).toHaveValue("1");
    expect(field("成交單價")).toHaveValue("600");
  });

  test("[REC-R7.3] goes to the plan page from the editor window", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForAccountRecords();
    exceedRecordQuota(backend);

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    const upsell = await screen.findByRole("dialog", {
      name: /這個月的新增額度已用完/u,
    });
    await user.click(
      within(upsell).getByRole("button", { name: "查看 Standard 方案" }),
    );

    await waitFor(() => expect(getCurrentPath()).toBe("/settings/current-plan"));
    expect(discardDialog()).not.toBeInTheDocument();
    expect(editorWindow()).not.toBeInTheDocument();
  });

  test("[REC-R7.4] goes to the plan page from the edit page", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();
    exceedRecordQuota(backend);

    await openFromSpeedDial("新增交易紀錄");
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    const upsell = await screen.findByRole("dialog", {
      name: /這個月的新增額度已用完/u,
    });
    await user.click(
      within(upsell).getByRole("button", { name: "查看 Standard 方案" }),
    );

    await waitFor(() => expect(getCurrentPath()).toBe("/settings/current-plan"));
    expect(discardDialog()).not.toBeInTheDocument();
  });
});

describe("editing records", () => {
  test("[REC-R8.1] edits a trade record and lists the change", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    await openRow(/2317鴻海賣出/u);
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "編輯交易紀錄" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "賣出", selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "股", selected: true })).toBeInTheDocument();
    expect(field("成交股數")).toHaveValue("200");
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "100");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(readDayGroups().find(({ date }) => date === "2024-05-02")?.rows).toEqual([
      "2317鴻海賣出100股×150",
    ]);
  });

  test("[REC-R8.2] edits a cash dividend and lists the change", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    await openRow(/2330台積電股利/u);
    const dialog = screen.getByRole("dialog");
    await user.clear(field("入帳金額"));
    await user.type(field("入帳金額"), "1800");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(readDayGroups().find(({ date }) => date === "2024-07-15")?.rows).toEqual([
      "2330台積電股利1,800",
    ]);
  });

  test("[REC-R11.2] opens the editor window from a row in the wide layout", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    await openRow(/2330台積電買進/u);

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "編輯交易紀錄" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /已選股票：台積電，證券代號 2330/u }),
    ).toBeInTheDocument();
    expect(field("交易日期")).toHaveValue("2024-03-01");
    expect(
      screen.getByRole("tab", { name: "買進", selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
    expect(field("成交股數")).toHaveValue("1");
    expect(field("成交單價")).toHaveValue("600");
    expect(field("費用與稅")).toHaveValue("855");
    expect(getCurrentPath()).toBe("/records");
  });
});

describe("the add menu", () => {
  test("[REC-R10.1] opens the cash dividend window from the sidebar menu", async () => {
    renderAppWithRecords("/", { viewport: DESKTOP });
    await waitForAccountRecords();

    const dialog = await openSidebarMenuItem("新增現金股利");

    expect(
      within(dialog).getByRole("heading", { name: "新增現金股利" }),
    ).toBeInTheDocument();
    expect(getCurrentPath()).toBe("/");
    expect(screen.getByText("目前市值")).toBeInTheDocument();
  });

  test("[REC-R21.4] opens every step in the editor window", async () => {
    renderAppWithRecords("/", { viewport: DESKTOP });
    await waitForAccountRecords();

    await openTradeRecordWindowFromSidebar();

    for (const title of ["股票", "交易日期", "成交", "費用與稅"]) {
      expect(
        within(step(title)).queryByRole("button", { expanded: false }),
      ).not.toBeInTheDocument();
    }
    expect(within(step("股票")).getByRole("combobox")).toBeVisible();
    expect(field("交易日期")).toBeVisible();
    expect(field("成交股數")).toBeVisible();
    expect(field("成交單價")).toBeVisible();
    expect(field("費用與稅")).toBeVisible();
  });

  test("[REC-R23.12] shows the amount without holdings while records load", async () => {
    const { backend } = renderAppWithRecords("/", {
      viewport: DESKTOP,
      quotes: { "2330": makeQuote("2330", 1040) },
    });
    backend.on("get", "trade-records", () => new Promise(() => {}));

    await openTradeRecordWindowFromSidebar();
    await chooseStock("2330");
    await user.type(field("成交股數"), "3");
    await user.type(field("成交單價"), "1040");

    expect(store.getState().tradeRecord.hasLoaded).toBe(false);
    const summary = screen.getByRole("complementary", { name: "這筆紀錄的金額" });
    await waitFor(() => expect(summary).toHaveTextContent("3,124,446"));
    expect(within(summary).queryByText("庫存")).not.toBeInTheDocument();
  });
});

describe("leaving the edit page", () => {
  test("[REC-R12.1] goes back to the previous page after adding", async () => {
    renderAppWithRecords("/", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();

    await openFromSpeedDial("新增交易紀錄");
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/"));
  });

  test("[REC-R12.2] goes to the records page from an edit page opened by its URL", async () => {
    renderAppWithRecords("/records/cash-dividend/new", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();

    await chooseStock("2330");
    await expandStep("入帳日期");
    fireEvent.change(field("入帳日期"), { target: { value: "2024-07-15" } });
    await expandStep("入帳金額");
    await user.type(field("入帳金額"), "1500");
    await user.click(screen.getByRole("button", { name: "新增現金股利" }));
    expect(await screen.findByText("已新增現金股利")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(readDayGroups()).toEqual([
      { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
    ]);
  });

  test("[REC-R12.4] goes straight back to the records page after an edit", async () => {
    renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    await openRow(/2330台積電買進/u);
    expect(getCurrentPath()).toBe("/records/trade/1/edit");
    await expandStep("成交");
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "610");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    // A saved view would wait on its 「完成」 at the edit page's path.
    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(screen.queryByRole("button", { name: "完成" })).not.toBeInTheDocument();
  });

  test("[REC-R12.6] goes back to the previous page from the saved view's back arrow", async () => {
    renderAppWithRecords("/", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();

    await openFromSpeedDial("新增交易紀錄");
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/"));
    expect(discardDialog()).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("[REC-R13.1] goes back without asking when nothing changed", async () => {
    renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    await openRow(/2330台積電買進/u);
    expect(getCurrentPath()).toBe("/records/trade/1/edit");
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("[REC-R13.2] discards an unsaved change after asking", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();

    await openFromSpeedDial("新增交易紀錄");
    await expandStep("成交");
    await user.type(field("成交單價"), "600");
    await user.click(screen.getByRole("button", { name: "返回" }));

    const dialog = await screen.findByRole("dialog", { name: "捨棄變更？" });
    expect(
      within(dialog).getByText("離開後，尚未送出的內容不會被儲存。"),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "捨棄變更" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(backend.requestsTo("post", "trade-records")).toEqual([]);
    expect(rowTexts()).toEqual([]);
  });

  test("[REC-R13.3] keeps editing after asking", async () => {
    renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT });
    await waitForAccountRecords();

    await openFromSpeedDial("新增交易紀錄");
    await expandStep("成交");
    await user.type(field("成交單價"), "600");
    await user.click(screen.getByRole("button", { name: "返回" }));
    const dialog = await screen.findByRole("dialog", { name: "捨棄變更？" });
    await user.click(within(dialog).getByRole("button", { name: "繼續編輯" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(getCurrentPath()).toBe("/records/trade/new");
    expect(field("成交單價")).toHaveValue("600");
  });

  test("[REC-R13.9] asks each time Back closes a changed editor window", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForAccountRecords();

    await openTradeRecordWindowFromSidebar();
    await user.type(field("成交單價"), "600");
    await pressBack();
    const firstAsk = await screen.findByRole("dialog", { name: "捨棄變更？" });
    await user.click(within(firstAsk).getByRole("button", { name: "繼續編輯" }));

    await waitFor(() => expect(firstAsk).not.toBeInTheDocument());
    expect(editorWindow()).toBeInTheDocument();
    expect(field("成交單價")).toHaveValue("600");
    await pressBack();
    expect(
      await screen.findByRole("dialog", { name: "捨棄變更？" }),
    ).toBeInTheDocument();
  });

  test("[REC-R14.1] tells that the record to edit is missing", async () => {
    renderAppWithRecords("/records/trade/999999/edit", {
      viewport: PHONE_PORTRAIT,
      ...SAMPLE_RECORDS,
    });
    await waitForAccountRecords();

    expect(
      await screen.findByText("找不到這筆資料，可能已經被刪除或尚未載入完成。"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "返回" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

describe("from the stock details page", () => {
  test("[REC-R10.2] opens the cash dividend page for the stock", async () => {
    renderAppWithRecords("/market/2330", {
      viewport: PHONE_PORTRAIT,
      quotes: { "2330": makeQuote("2330", 600) },
    });
    await waitForAccountRecords();

    await openFromSpeedDial("新增現金股利");

    await waitFor(() => expect(getCurrentPath()).toBe("/records/cash-dividend/new"));
    expect(window.location.search).toBe("?sid=2330");
    await waitFor(() => expect(summaryOf("股票")).toContain("2330 台積電"));
  });

  test("[REC-R13.8] goes back to the stock without asking", async () => {
    renderAppWithRecords("/market/2330", {
      viewport: PHONE_PORTRAIT,
      quotes: { "2330": makeQuote("2330", 600) },
    });
    await waitForAccountRecords();

    await openFromSpeedDial("新增交易紀錄");
    await waitFor(() => expect(summaryOf("股票")).toContain("2330 台積電"));
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/market/2330"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the records list", () => {
  test("[REC-R16.1] loads 15 rows at a time up to the oldest record", async () => {
    const loadMoreCallbacks: (() => void)[] = [];
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        public constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          loadMoreCallbacks.push(() => callback([{ isIntersecting: true }]));
        }
        public observe(): void {}
        public disconnect(): void {}
      },
    );
    const cashDividendRecords = Array.from({ length: 40 }, (_, index) => ({
      id: index + 1,
      sid: "2330",
      company_name: "台積電",
      deal_time: new Date(Date.UTC(2024, 0, 1 + index)).toISOString().slice(0, 10),
      cash_dividend: 100 + index,
    }));
    renderAppWithRecords("/records", { viewport: DESKTOP, cashDividendRecords });
    await waitForAccountRecords();

    await waitFor(() => expect(rowTexts()).toHaveLength(15));
    for (let rounds = 0; rowTexts().length < 40 && rounds < 10; rounds++) {
      act(() => loadMoreCallbacks.at(-1)?.());
    }

    const groups = readDayGroups();
    expect(rowTexts()).toHaveLength(40);
    expect(new Set(rowTexts()).size).toBe(40);
    expect(groups.at(-1)?.date).toBe("2024-01-01");
    expect(groups.every(({ rows }) => rows.length === 1)).toBe(true);
    vi.unstubAllGlobals();
  });

  test("[REC-R17.1] searches by stock ID", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    await user.type(screen.getByRole("textbox"), "2330");

    await waitFor(() =>
      expect(readDayGroups()).toEqual([
        { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
        { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
      ]),
    );
  });

  test("[REC-R17.2] takes the search text from the URL", async () => {
    renderAppWithRecords("/records?sid=2317", { viewport: DESKTOP, ...SAMPLE_RECORDS });
    await waitForAccountRecords();

    expect(screen.getByRole("textbox")).toHaveValue("2317");
    await waitFor(() =>
      expect(readDayGroups()).toEqual([
        { date: "2024-05-02", rows: ["2317鴻海賣出200股×150"] },
        { date: "2024-04-01", rows: ["2317鴻海買進200股×140"] },
      ]),
    );
  });

  test("[REC-R19.1] shows what another device changed after a reload", async () => {
    const { backend, records } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      ...SAMPLE_RECORDS,
    });
    await waitForAccountRecords();
    await waitFor(() => expect(rowTexts()).toHaveLength(4));

    // Another device adds one trade record and deletes another.
    records.createTradeRecord({
      sid: "2330",
      deal_time: "2024-06-03",
      deal_quantity: 100,
      deal_price: 610,
      handling_fee: 86,
    });
    records.deleteTradeRecord(sell2317.id);
    const reloaded = await reloadApp();
    await waitForAccountRecords(reloaded.store);

    await waitFor(() =>
      expect(readDayGroups()).toEqual([
        { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
        { date: "2024-06-03", rows: ["2330台積電買進100股×610"] },
        { date: "2024-04-01", rows: ["2317鴻海買進200股×140"] },
        { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
      ]),
    );
    // The reload asked only for the changes since the records the page kept.
    expect(backend.requestsTo("get", "trade-records?since_revision=0")).toHaveLength(1);
  });
});

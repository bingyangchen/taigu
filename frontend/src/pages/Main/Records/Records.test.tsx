import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { store } from "../../../redux/store";
import {
  makeQuote,
  renderAppWithRecords,
  waitForMainToLoad,
} from "../../../testing/accountRecords";
import { endAnimation, endRipples } from "../../../testing/animation";
import { reloadApp } from "../../../testing/appEnvironment";
import {
  type FetchStub,
  holdAnswer,
  type StubbedResponse,
  TOO_MANY_REQUESTS,
} from "../../../testing/fetch";
import {
  chooseStock,
  clickSpeedDialOption,
  expandStep,
  field,
  findSidebar,
  openFromSpeedDial,
  openSidebarMenuItem,
  readDayGroups,
  REC_R15_1_RECORDS,
  SELL_2317,
  step,
  summaryOf,
} from "../../../testing/recordPages";
import { getCurrentPath, pressBack } from "../../../testing/router";
import { DESKTOP, PHONE_PORTRAIT, type Viewport } from "../../../testing/viewport";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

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

const discardDialog = (): HTMLElement | null => screen.queryByText("捨棄變更？");

const dayRows = (): { date: string; rows: string[] }[] =>
  readDayGroups().map(({ header, rows }) => ({ date: header.slice(0, 10), rows }));

const rowTexts = (): string[] => readDayGroups().flatMap(({ rows }) => rows);

/** Opens a row's editor, which happens once its ripple ends. */
async function openRow(name: RegExp): Promise<void> {
  await user.click(await screen.findByRole("button", { name }));
  endRipples();
}

/** Fills the trade record of REC-R1.1. */
async function fillTradeRecord(): Promise<void> {
  await chooseStock(user, "2330");
  await expandStep(user, "交易日期");
  fireEvent.change(field("交易日期"), { target: { value: "2024-03-01" } });
  await expandStep(user, "成交");
  await user.type(field("成交股數"), "1");
  await user.type(field("成交單價"), "600");
}

function expectFilledTradeRecord(): void {
  expect(screen.getByRole("button", { name: "台積電2330更換" })).toBeInTheDocument();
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

async function expectRecordsLoadedInBatches(viewport: Viewport): Promise<void> {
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
  renderAppWithRecords("/records", { viewport, cashDividendRecords });
  await waitForMainToLoad();

  await waitFor(() => expect(rowTexts()).toHaveLength(15));
  for (let rounds = 0; rowTexts().length < 40 && rounds < 10; rounds++) {
    act(() => loadMoreCallbacks.at(-1)?.());
  }

  const days = dayRows();
  expect(rowTexts()).toHaveLength(40);
  expect(new Set(rowTexts()).size).toBe(40);
  expect(days.at(-1)?.date).toBe("2024-01-01");
  expect(days.every(({ rows }) => rows.length === 1)).toBe(true);
}

describe("adding records", () => {
  test("[REC-R1.1] adds a buy record and lists it", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    expect(field("費用與稅")).toHaveValue("855");
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(dayRows()).toEqual([
      { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
    ]);
  });

  test("[REC-R2.1] adds a cash dividend and lists it", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openSidebarMenuItem(user, "新增現金股利");
    await chooseStock(user, "2330");
    fireEvent.change(field("入帳日期"), { target: { value: "2024-07-15" } });
    await user.type(field("入帳金額"), "1500");
    await user.click(screen.getByRole("button", { name: "新增現金股利" }));

    expect(await screen.findByText("已新增現金股利")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(dayRows()).toEqual([{ date: "2024-07-15", rows: ["2330台積電股利1,500"] }]);
  });

  test("[REC-R4.1] keeps the editor open when the backend cannot be reached", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    backend.on("post", "trade-records", "network-error");
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    expect(await screen.findByRole("alert", { hidden: true })).toBeInTheDocument();
    expect(editorWindow()).toBeInTheDocument();
    expectFilledTradeRecord();
    expect(rowTexts()).toEqual([]);
  });
});

describe("too many requests", () => {
  test("[REC-R30.1] keeps the editor open when too many records were added", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    backend.on("post", "trade-records", TOO_MANY_REQUESTS);
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
      TOO_MANY_REQUESTS.body.message,
    );
    expect(editorWindow()).toBeInTheDocument();
    expectFilledTradeRecord();
  });

  test("[REC-R30.3] keeps the record when it was edited too many times", async () => {
    const { backend } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      ...REC_R15_1_RECORDS,
    });
    await waitForMainToLoad();

    await openRow(/2317鴻海賣出/u);
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "160");
    backend.on("post", `trade-records/${SELL_2317.id}`, TOO_MANY_REQUESTS);
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
      TOO_MANY_REQUESTS.body.message,
    );
    expect(editorWindow()).toBeInTheDocument();
    expect(field("成交單價")).toHaveValue("160");
    await pressBack();
    const discard = await screen.findByRole("dialog", { name: "捨棄變更？" });
    await user.click(within(discard).getByRole("button", { name: "捨棄變更" }));
    await waitFor(() => expect(rowTexts()).toContain("2317鴻海賣出200股×150"));
  });

  test("[REC-R30.4] keeps the editor open when too many cash dividends were added", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openSidebarMenuItem(user, "新增現金股利");
    await chooseStock(user, "2330");
    await user.type(field("入帳金額"), "1500");
    backend.on("post", "cash-dividends", TOO_MANY_REQUESTS);
    await user.click(screen.getByRole("button", { name: "新增現金股利" }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
      TOO_MANY_REQUESTS.body.message,
    );
    expect(field("入帳金額")).toHaveValue("1,500");
  });

  test("[ACCT-R5.5] keeps the editor and the login when the token refresh gets a 429", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    backend.on("post", "trade-records", { status: 401 });
    backend.on("get", "account/me?check_session=1", { status: 401 });
    backend.on("post", "account/refresh-token", TOO_MANY_REQUESTS);
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
      TOO_MANY_REQUESTS.body.message,
    );
    expect(getCurrentPath()).toBe("/records");
    expect(editorWindow()).toBeInTheDocument();
    expectFilledTradeRecord();
  });
});

describe("quota", () => {
  test("[REC-R7.1] keeps the editor window open after the quota stops a record", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();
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
    await waitForMainToLoad();
    exceedRecordQuota(backend);

    await openFromSpeedDial(user, "新增交易紀錄");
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
    await waitForMainToLoad();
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
    await waitForMainToLoad();
    exceedRecordQuota(backend);

    await openFromSpeedDial(user, "新增交易紀錄");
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
    renderAppWithRecords("/records", { viewport: DESKTOP, ...REC_R15_1_RECORDS });
    await waitForMainToLoad();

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
    expect(dayRows().find(({ date }) => date === "2024-05-02")?.rows).toEqual([
      "2317鴻海賣出100股×150",
    ]);
  });

  test("[REC-R8.2] edits a cash dividend and lists the change", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...REC_R15_1_RECORDS });
    await waitForMainToLoad();

    await openRow(/2330台積電股利/u);
    const dialog = screen.getByRole("dialog");
    await user.clear(field("入帳金額"));
    await user.type(field("入帳金額"), "1800");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(dayRows().find(({ date }) => date === "2024-07-15")?.rows).toEqual([
      "2330台積電股利1,800",
    ]);
  });

  test("[REC-R11.2] opens the editor window from a row in the wide layout", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...REC_R15_1_RECORDS });
    await waitForMainToLoad();

    await openRow(/2330台積電買進/u);

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "編輯交易紀錄" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "台積電2330更換" }),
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

  test("[REC-R11.3] opens the stock's details from the stock in a row", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...REC_R15_1_RECORDS });
    await waitForMainToLoad();
    const row = (
      await screen.findByRole("button", { name: /2330台積電買進/u })
    ).closest("[data-scroll-anchor]") as HTMLElement;

    await user.click(within(row).getByRole("link", { name: /^2330\s*台積電$/u }));
    // A ripple the click started would open the editor once it ends.
    endRipples();

    expect(getCurrentPath()).toBe("/market/2330");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the add menu", () => {
  test("[REC-R10.1] opens the cash dividend window from the sidebar menu", async () => {
    renderAppWithRecords("/", { viewport: DESKTOP });
    await waitForMainToLoad();

    const dialog = await openSidebarMenuItem(user, "新增現金股利");

    expect(
      within(dialog).getByRole("heading", { name: "新增現金股利" }),
    ).toBeInTheDocument();
    expect(getCurrentPath()).toBe("/");
    // The dialog hides the page behind it from the accessibility tree.
    expect(screen.getByText("記下你的第一筆交易")).toBeInTheDocument();
  });

  test("[REC-R21.4] opens every step in the editor window", async () => {
    renderAppWithRecords("/", { viewport: DESKTOP });
    await waitForMainToLoad();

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
    await chooseStock(user, "2330");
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
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增交易紀錄");
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/"));
  });

  test("[REC-R12.2] goes to the records page from an edit page opened by its URL", async () => {
    renderAppWithRecords("/records/cash-dividend/new", { viewport: PHONE_PORTRAIT });
    await waitForMainToLoad();

    await chooseStock(user, "2330");
    await expandStep(user, "入帳日期");
    fireEvent.change(field("入帳日期"), { target: { value: "2024-07-15" } });
    await expandStep(user, "入帳金額");
    await user.type(field("入帳金額"), "1500");
    await user.click(screen.getByRole("button", { name: "新增現金股利" }));
    expect(await screen.findByText("已新增現金股利")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "完成" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(dayRows()).toEqual([{ date: "2024-07-15", rows: ["2330台積電股利1,500"] }]);
  });

  test("[REC-R12.4] goes straight back to the records page after an edit", async () => {
    renderAppWithRecords("/records", {
      viewport: PHONE_PORTRAIT,
      ...REC_R15_1_RECORDS,
    });
    await waitForMainToLoad();

    await openRow(/2330台積電買進/u);
    expect(getCurrentPath()).toBe("/records/trade/1/edit");
    await expandStep(user, "成交");
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "610");
    await user.click(screen.getByRole("button", { name: "儲存變更" }));

    // A saved view would wait on its 「完成」 at the edit page's path.
    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(screen.queryByRole("button", { name: "完成" })).not.toBeInTheDocument();
  });

  test("[REC-R12.6] goes back to the previous page from the saved view's back arrow", async () => {
    renderAppWithRecords("/", { viewport: PHONE_PORTRAIT });
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增交易紀錄");
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/"));
    expect(discardDialog()).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("[REC-R13.1] goes back without asking when nothing changed", async () => {
    renderAppWithRecords("/records", {
      viewport: PHONE_PORTRAIT,
      ...REC_R15_1_RECORDS,
    });
    await waitForMainToLoad();

    await openRow(/2330台積電買進/u);
    expect(getCurrentPath()).toBe("/records/trade/1/edit");
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/records"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("[REC-R13.2] discards an unsaved change after asking", async () => {
    const { backend } = renderAppWithRecords("/records", { viewport: PHONE_PORTRAIT });
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增交易紀錄");
    await expandStep(user, "成交");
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
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增交易紀錄");
    await expandStep(user, "成交");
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
    await waitForMainToLoad();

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
      ...REC_R15_1_RECORDS,
    });
    await waitForMainToLoad();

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
    await waitForMainToLoad();

    const option = await clickSpeedDialOption(user, "新增現金股利");
    expect(getCurrentPath()).toBe("/market/2330");

    act(() => endAnimation(option));
    expect(getCurrentPath()).toBe("/records/cash-dividend/new");
    expect(window.location.search).toBe("?sid=2330");
    await waitFor(() => expect(summaryOf("股票")).toContain("2330 台積電"));
  });

  test("[REC-R13.8] goes back to the stock without asking", async () => {
    renderAppWithRecords("/market/2330", {
      viewport: PHONE_PORTRAIT,
      quotes: { "2330": makeQuote("2330", 600) },
    });
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增交易紀錄");
    await waitFor(() => expect(summaryOf("股票")).toContain("2330 台積電"));
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/market/2330"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the records list", () => {
  test("[REC-R28.1] offers the first records when there are none", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP });
    await waitForMainToLoad();

    await screen.findByRole("heading", { name: "還沒有任何紀錄" });
    expect(readDayGroups()).toEqual([]);
    expect(screen.queryByRole("textbox", { name: /搜尋/u })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新增交易紀錄" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "新增現金股利" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("heading", { name: "新增現金股利" }),
    ).toBeInTheDocument();
  });

  test("[REC-R16.1] loads 15 rows at a time up to the oldest record", async () => {
    await expectRecordsLoadedInBatches(DESKTOP);
  });

  test("[REC-R16.2] loads every record at the width of an upright tablet", async () => {
    await expectRecordsLoadedInBatches({ width: 768, height: 1024 });
  });

  test("[REC-R16.3] loads every record on a phone turned sideways", async () => {
    await expectRecordsLoadedInBatches({ width: 844, height: 390 });
  });

  test("[REC-R17.1] searches by stock ID", async () => {
    renderAppWithRecords("/records", { viewport: DESKTOP, ...REC_R15_1_RECORDS });
    await waitForMainToLoad();

    await user.type(screen.getByRole("textbox"), "2330");

    await waitFor(() =>
      expect(dayRows()).toEqual([
        { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
        { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
      ]),
    );
  });

  test("[REC-R17.2] takes the search text from the URL", async () => {
    renderAppWithRecords("/records?sid=2317", {
      viewport: DESKTOP,
      ...REC_R15_1_RECORDS,
    });
    await waitForMainToLoad();

    expect(screen.getByRole("textbox")).toHaveValue("2317");
    await waitFor(() =>
      expect(dayRows()).toEqual([
        { date: "2024-05-02", rows: ["2317鴻海賣出200股×150"] },
        { date: "2024-04-01", rows: ["2317鴻海買進200股×140"] },
      ]),
    );
  });

  test("[REC-R19.1] shows what another device changed after a reload", async () => {
    const { backend, records } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      ...REC_R15_1_RECORDS,
    });
    await waitForMainToLoad();
    await waitFor(() => expect(rowTexts()).toHaveLength(4));

    // Another device adds one trade record and deletes another.
    records.createTradeRecord({
      sid: "2330",
      deal_time: "2024-06-03",
      deal_quantity: 100,
      deal_price: 610,
      handling_fee: 86,
    });
    records.deleteTradeRecord(SELL_2317.id);
    const reloaded = await reloadApp();
    await waitForMainToLoad(reloaded.store);

    await waitFor(() =>
      expect(dayRows()).toEqual([
        { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
        { date: "2024-06-03", rows: ["2330台積電買進100股×610"] },
        { date: "2024-04-01", rows: ["2317鴻海買進200股×140"] },
        { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
      ]),
    );
    // The reload asked only for the changes since the records the page kept.
    expect(backend.requestsTo("get", "trade-records?since_revision=3")).toHaveLength(1);
  });

  test("[REC-R19.2] shows every record after a failed load and a record added since", async () => {
    const { records } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      tradeRecords: REC_R15_1_RECORDS.tradeRecords.slice(0, 2),
    });
    records.setTradeRecordsReadable(false);
    await waitFor(() => expect(store.getState().tradeRecord.didLoadFail).toBe(true));
    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();

    records.setTradeRecordsReadable(true);
    const reloaded = await reloadApp();
    await waitForMainToLoad(reloaded.store);

    await waitFor(() => expect(rowTexts()).toHaveLength(3));
  });

  test("[REC-R19.3] shows what another device added after a visit to the settings", async () => {
    const { records, router } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      tradeRecords: [SELL_2317],
    });
    await waitForMainToLoad();
    records.createTradeRecord({
      sid: "2330",
      deal_time: "2024-06-03",
      deal_quantity: 100,
      deal_price: 610,
      handling_fee: 86,
    });

    await act(() => router.navigate("/settings"));
    await act(() => router.navigate("/records"));

    await waitFor(() =>
      expect(rowTexts()).toEqual(["2330台積電買進100股×610", "2317鴻海賣出200股×150"]),
    );
  });

  test("[REC-R19.4] keeps a record added while the records are being read", async () => {
    const { backend, records } = renderAppWithRecords("/records", {
      viewport: DESKTOP,
      tradeRecords: [SELL_2317],
    });
    records.setTradeRecordsReadable(false);
    const retryButton = await screen.findByRole("button", { name: "重試" });
    const answerRead = holdAnswer(backend, "get", "trade-records");
    const makeAnswer = (): StubbedResponse => ({
      body: {
        last_revision: 1,
        updates: [...records.tradeRecords],
        deletes: [],
        is_full_snapshot: true,
      },
    });
    const answerBeforeSave = makeAnswer();

    await user.click(retryButton);
    await openTradeRecordWindowFromSidebar();
    await fillTradeRecord();
    await user.click(screen.getByRole("button", { name: "新增買進紀錄" }));
    await user.click(await screen.findByRole("button", { name: "完成" }));
    await answerRead(answerBeforeSave);
    await waitFor(() =>
      expect(backend.requestsTo("get", "trade-records")).toHaveLength(3),
    );
    await answerRead(makeAnswer());

    await waitFor(() =>
      expect(rowTexts()).toEqual([
        "2317鴻海賣出200股×150",
        "2330台積電買進1,000股×600",
      ]),
    );
  });
});

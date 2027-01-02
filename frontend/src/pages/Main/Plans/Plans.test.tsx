import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import dollarSignStyles from "../../../components/DollarSign/DollarSign.module.scss";
import { store } from "../../../redux/store";
import {
  makeDelistedQuote,
  makeQuote,
  renderAppWithRecords,
  SID_TO_COMPANY_NAME,
  waitForMainToLoad,
} from "../../../testing/accountRecords";
import { endRipples } from "../../../testing/animation";
import { type FetchStub, TOO_MANY_REQUESTS } from "../../../testing/fetch";
import {
  chooseStock,
  expandStep,
  field,
  openFromSpeedDial,
  openSidebarMenuItem,
  readRowNames,
  step,
  summaryOf,
} from "../../../testing/recordPages";
import { getCurrentPath } from "../../../testing/router";
import { DESKTOP, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { TradePlan, TradeRecord } from "../../../types";

let user: UserEvent;

beforeEach(() => {
  user = userEvent.setup();
});

const plan2330: TradePlan = {
  id: 1,
  sid: "2330",
  company_name: "台積電",
  plan_type: "buy",
  target_price: 570,
  target_quantity: 1000,
};
const plan2317: TradePlan = {
  id: 2,
  sid: "2317",
  company_name: "鴻海",
  plan_type: "buy",
  target_price: 98,
  target_quantity: 1000,
};

const planEditorWindow = (): HTMLElement | null =>
  screen
    .queryAllByRole("dialog")
    .find((dialog) =>
      within(dialog).queryByRole("heading", { name: "新增買賣計畫" }),
    ) ?? null;

/** The rows of the plans list, each as its name with whitespace taken out. */
const planRows = (): string[] =>
  readRowNames(document.body).filter((name) => /^\d{4}\S*買賣計畫/u.test(name));

async function fillTarget(): Promise<void> {
  await expandStep(user, "目標");
  await user.click(
    within(screen.getByRole("tablist", { name: "股數單位" })).getByRole("tab", {
      name: "股",
    }),
  );
  await user.type(field("目標股數"), "1000");
  await user.type(field("目標價"), "500");
}

function expectFilledPlan(): void {
  // The narrow page shows one step at a time, the others as their summaries.
  if (within(step("股票")).queryByRole("button", { expanded: false })) {
    expect(summaryOf("股票")).toContain("2330 台積電");
  } else {
    expect(screen.getByRole("button", { name: "台積電2330更換" })).toBeInTheDocument();
  }
  expect(screen.getByRole("tab", { name: "買進", selected: true })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "股", selected: true })).toBeInTheDocument();
  expect(field("目標股數")).toHaveValue("1,000");
  expect(field("目標價")).toHaveValue("500");
}

function exceedPlanQuota(backend: FetchStub): void {
  backend.on("post", "trade-plans", {
    status: 402,
    body: {
      code: "QUOTA_EXCEEDED",
      resource: "trade_plans",
      message: "Free 方案每月最多只能新增 10 筆買賣計畫。",
    },
  });
  // Left unanswered: these tests check only that the plan page opens.
  backend.on("get", "billing/subscription", () => new Promise(() => {}));
}

const findUpsell = (): Promise<HTMLElement> =>
  screen.findByRole("dialog", { name: /這個月的買賣計畫額度已用完/u });

describe("the plans list", () => {
  const buy = (id: number, sid: string): TradeRecord => ({
    id,
    sid,
    company_name: SID_TO_COMPANY_NAME[sid],
    deal_time: "2024-01-02",
    deal_price: 100,
    deal_quantity: 1000,
    handling_fee: 0,
  });

  test("[PLAN-R16.1] offers a first plan when there is none", async () => {
    renderAppWithRecords("/plans", { viewport: DESKTOP });
    await waitForMainToLoad();

    const add = await screen.findByRole("button", { name: "新增買賣計畫" });
    expect(planRows()).toEqual([]);
    expect(screen.queryByRole("textbox", { name: /搜尋/u })).not.toBeInTheDocument();

    await user.click(add);
    expect(planEditorWindow()).not.toBeNull();
  });

  test("[PLAN-R3.1] lists the plan closest to its price first", async () => {
    renderAppWithRecords("/plans", {
      viewport: DESKTOP,
      tradeRecords: [buy(1, "2330"), buy(2, "2317")],
      // The backend lists plans in the order they were added.
      tradePlans: [plan2330, plan2317],
      quotes: { "2330": makeQuote("2330", 600), "2317": makeQuote("2317", 100) },
    });
    await waitForMainToLoad();

    await waitFor(() =>
      expect(planRows()).toEqual([
        "2317鴻海買賣計畫買進1,000股目標價98",
        "2330台積電買賣計畫買進1,000股目標價570",
      ]),
    );
  });

  test("[PLAN-R3.2] lists the plan of a delisted stock after the plans with a gap", async () => {
    const plan2888: TradePlan = {
      id: 3,
      sid: "2888",
      company_name: "新光金",
      plan_type: "buy",
      target_price: 11.5,
      target_quantity: 1000,
    };
    renderAppWithRecords("/plans", {
      viewport: DESKTOP,
      tradeRecords: [buy(1, "2330"), buy(2, "2888")],
      // 2888's target is 2.5% from its last price, nearer than 2330's 5%.
      tradePlans: [plan2888, plan2330],
      quotes: {
        "2330": makeQuote("2330", 600),
        "2888": makeDelistedQuote("2888", 11.8),
      },
    });
    await waitForMainToLoad();

    await waitFor(() =>
      expect(planRows()).toEqual([
        "2330台積電買賣計畫買進1,000股目標價570",
        "2888新光金買賣計畫買進1,000股目標價11.5",
      ]),
    );
  });

  test("[PLAN-R3.3] lists the plan of a stock without a price after the plans with a gap", async () => {
    renderAppWithRecords("/plans", {
      viewport: DESKTOP,
      tradeRecords: [buy(1, "2330"), buy(2, "2317")],
      tradePlans: [plan2317, plan2330],
      // 2317 is left out, so the page has no price of it.
      quotes: { "2330": makeQuote("2330", 600) },
    });
    await waitForMainToLoad();

    await waitFor(() =>
      expect(planRows()).toEqual([
        "2330台積電買賣計畫買進1,000股目標價570",
        "2317鴻海買賣計畫買進1,000股目標價98",
      ]),
    );
  });

  test("[PLAN-R4.2] opens the plans of the stock in the address", async () => {
    renderAppWithRecords("/plans?sid=2330", {
      viewport: DESKTOP,
      tradePlans: [plan2330, plan2317],
    });
    await waitForMainToLoad();

    expect(screen.getByPlaceholderText("輸入證券代號或名稱")).toHaveValue("2330");
    // The plans load beside the records and may arrive after the page shows.
    await waitFor(() =>
      expect(planRows()).toEqual(["2330台積電買賣計畫買進1,000股目標價570"]),
    );
  });

  test("[PLAN-R10.1] says a missing plan cannot be found", async () => {
    renderAppWithRecords("/plans/999999/edit", { viewport: PHONE_PORTRAIT });
    await waitForMainToLoad();

    expect(
      screen.getByText("找不到這筆資料，可能已經被刪除或尚未載入完成。"),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("目標價")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("目標股數")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "",
    ]);
    expect(screen.getByRole("button", { name: "返回" })).toBeInTheDocument();
  });
});

describe("adding plans", () => {
  test("[PLAN-R5.2] adds a plan from a stock's details page in the narrow layout", async () => {
    const { router } = renderAppWithRecords("/market/2330", {
      viewport: PHONE_PORTRAIT,
      quotes: { "2330": makeQuote("2330", 600) },
    });
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增買賣計畫");
    expect(getCurrentPath()).toBe("/plans/new");
    expect(router.state.location.search).toBe("?sid=2330");
    await waitFor(() => expect(summaryOf("股票")).toContain("2330 台積電"));
    await fillTarget();
    await user.click(screen.getByRole("button", { name: "新增買進計畫" }));
    await user.click(await screen.findByRole("button", { name: "完成" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/market/2330"));
    await act(() => router.navigate("/plans"));
    expect(planRows()).toEqual(["2330台積電買賣計畫買進1,000股目標價500"]);
    // DollarSign draws its 「$」 in CSS, which tests do not load (see PLAN-R2.3).
    expect(screen.getByText("500").firstElementChild).toHaveClass(
      dollarSignStyles.main,
    );
  });

  test("[PLAN-R5.3] keeps the edit page after the quota stops a plan", async () => {
    const { backend } = renderAppWithRecords("/plans", { viewport: PHONE_PORTRAIT });
    await waitForMainToLoad();
    exceedPlanQuota(backend);

    await openFromSpeedDial(user, "新增買賣計畫");
    await chooseStock(user, "2330");
    await fillTarget();
    await user.click(screen.getByRole("button", { name: "新增買進計畫" }));
    const upsell = await findUpsell();
    await user.click(within(upsell).getByRole("button", { name: "稍後再說" }));

    await waitFor(() => expect(upsell).not.toBeInTheDocument());
    expect(getCurrentPath()).toBe("/plans/new");
    expect(screen.getByRole("heading", { name: "新增買賣計畫" })).toBeInTheDocument();
    expectFilledPlan();
    expect(store.getState().tradePlan.tradePlans).toEqual([]);
  });

  test("[PLAN-R5.4] keeps the editor window open after the quota stops a plan", async () => {
    const { backend } = renderAppWithRecords("/plans", { viewport: DESKTOP });
    await waitForMainToLoad();
    exceedPlanQuota(backend);

    await openSidebarMenuItem(user, "新增買賣計畫");
    await chooseStock(user, "2330");
    await fillTarget();
    await user.click(screen.getByRole("button", { name: "新增買進計畫" }));
    const upsell = await findUpsell();
    await user.click(within(upsell).getByRole("button", { name: "稍後再說" }));

    await waitFor(() => expect(upsell).not.toBeInTheDocument());
    expect(planEditorWindow()).toBeInTheDocument();
    expectFilledPlan();
    expect(planRows()).toEqual([]);
  });

  test("[PLAN-R5.5] goes to the plan page from the editor window", async () => {
    const { backend } = renderAppWithRecords("/plans", { viewport: DESKTOP });
    await waitForMainToLoad();
    exceedPlanQuota(backend);

    await openSidebarMenuItem(user, "新增買賣計畫");
    await chooseStock(user, "2330");
    await fillTarget();
    await user.click(screen.getByRole("button", { name: "新增買進計畫" }));
    const upsell = await findUpsell();
    await user.click(
      within(upsell).getByRole("button", { name: "查看 Standard 方案" }),
    );

    await waitFor(() => expect(getCurrentPath()).toBe("/settings/current-plan"));
    expect(screen.queryByText("捨棄變更？")).not.toBeInTheDocument();
    expect(planEditorWindow()).not.toBeInTheDocument();
  });

  test("[PLAN-R13.1] keeps the editor open when the backend cannot be reached", async () => {
    const { backend } = renderAppWithRecords("/plans", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openSidebarMenuItem(user, "新增買賣計畫");
    await chooseStock(user, "2330");
    await fillTarget();
    backend.on("post", "trade-plans", "network-error");
    await user.click(screen.getByRole("button", { name: "新增買進計畫" }));

    expect(await screen.findByRole("alert", { hidden: true })).toBeInTheDocument();
    expect(planEditorWindow()).toBeInTheDocument();
    expectFilledPlan();
    expect(planRows()).toEqual([]);
  });

  test("[REC-R30.4] keeps the editor open when too many plans were added", async () => {
    const { backend } = renderAppWithRecords("/plans", { viewport: DESKTOP });
    await waitForMainToLoad();

    await openSidebarMenuItem(user, "新增買賣計畫");
    await chooseStock(user, "2330");
    await fillTarget();
    backend.on("post", "trade-plans", TOO_MANY_REQUESTS);
    await user.click(screen.getByRole("button", { name: "新增買進計畫" }));

    expect(await screen.findByRole("alert", { hidden: true })).toHaveTextContent(
      TOO_MANY_REQUESTS.body.message,
    );
    expect(planEditorWindow()).toBeInTheDocument();
    expectFilledPlan();
  });
});

describe("leaving the edit page", () => {
  test("[PLAN-R11.1] asks before leaving a changed plan", async () => {
    renderAppWithRecords("/plans", { viewport: PHONE_PORTRAIT });
    await waitForMainToLoad();

    await openFromSpeedDial(user, "新增買賣計畫");
    await expandStep(user, "目標");
    await user.type(field("目標價"), "500");
    await user.click(screen.getByRole("button", { name: "返回" }));

    const dialog = await screen.findByRole("dialog", { name: "捨棄變更？" });
    expect(
      within(dialog).getByText("離開後，尚未送出的內容不會被儲存。"),
    ).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["繼續編輯", "捨棄變更"]);
  });

  test("[PLAN-R11.2] goes back without asking when nothing changed", async () => {
    renderAppWithRecords("/plans", {
      viewport: PHONE_PORTRAIT,
      tradePlans: [plan2330],
    });
    await waitForMainToLoad();

    await user.click(await screen.findByRole("button", { name: /2330台積電/u }));
    endRipples();
    expect(getCurrentPath()).toBe("/plans/1/edit");
    await user.click(screen.getByRole("button", { name: "返回" }));

    await waitFor(() => expect(getCurrentPath()).toBe("/plans"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

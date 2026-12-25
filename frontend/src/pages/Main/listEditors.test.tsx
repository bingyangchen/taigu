import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { Provider } from "react-redux";
import { Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

import { TradePlanEditor } from "../../components";
import dollarSignStyles from "../../components/DollarSign/DollarSign.module.scss";
import accountReducer from "../../redux/slices/AccountSlice";
import cashDividendReducer from "../../redux/slices/CashDividendRecordSlice";
import handlingFeeDiscountReducer from "../../redux/slices/HandlingFeeDiscountSlice";
import loadStatusReducer from "../../redux/slices/LoadStatusSlice";
import mainPageReducer from "../../redux/slices/MainPageSlice";
import memoReducer from "../../redux/slices/MemoSlice";
import planUpsellReducer from "../../redux/slices/PlanUpsellSlice";
import settingsPageReducer from "../../redux/slices/SettingsPageSlice";
import stockInfoReducer from "../../redux/slices/StockInfoSlice";
import toastReducer from "../../redux/slices/ToastSlice";
import tradePlanReducer from "../../redux/slices/TradePlanSlice";
import tradeRecordReducer from "../../redux/slices/TradeRecordSlice";
import { endRipples } from "../../testing/animation";
import { getByCombinedText } from "../../testing/combinedText";
import { stubFetch } from "../../testing/fetch";
import { field, step, summaryOf } from "../../testing/recordPages";
import { pressBack, TestRouter } from "../../testing/router";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../testing/viewport";
import type {
  CashDividendRecord,
  HandlingFeeDiscount,
  TradePlan,
  TradeRecord,
} from "../../types";
import Api from "../../utils/api";
import {
  CashDividendRecordEditRoute,
  HandlingFeeDiscountCreateRoute,
  HandlingFeeDiscountEditRoute,
  TradePlanEditRoute,
  TradeRecordEditRoute,
} from "./EditorRoutes/EditorRoutes";
import HandlingFee from "./HandlingFee/HandlingFee";
import Plans from "./Plans/Plans";
import Records from "./Records/Records";

// No delay between actions, so fake timers do not stall user-event.
const user = userEvent.setup({ delay: null });

vi.mock("../../storage/localDatabase");
vi.mock("./Details/Details", () => ({ default: () => null }));

const sendRequestThroughFetch = Api.sendRequest;
const sendRequest = vi.spyOn(Api, "sendRequest");

const reducer = {
  settingsPage: settingsPageReducer,
  account: accountReducer,
  tradeRecord: tradeRecordReducer,
  cashDividend: cashDividendReducer,
  stockInfo: stockInfoReducer,
  tradePlan: tradePlanReducer,
  memo: memoReducer,
  toast: toastReducer,
  planUpsell: planUpsellReducer,
  mainPage: mainPageReducer,
  handlingFeeDiscount: handlingFeeDiscountReducer,
  loadStatus: loadStatusReducer,
};

const tradeRecord2330: TradeRecord = {
  id: 1,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2024-03-01",
  deal_quantity: 1000,
  deal_price: 600,
  handling_fee: 855,
};

// The fee tests count from a total of 1,000.
const tradeRecordWithFee: TradeRecord = { ...tradeRecord2330, handling_fee: 1000 };

const cashDividend2330: CashDividendRecord = {
  id: 4,
  sid: "2330",
  company_name: "台積電",
  deal_time: "2024-07-15",
  cash_dividend: 1500,
};

const buyPlan2330: TradePlan = {
  id: "7",
  sid: "2330",
  company_name: "台積電",
  plan_type: "buy",
  target_price: 500,
  target_quantity: 1000,
};

const septemberDiscount: HandlingFeeDiscount = {
  id: 7,
  date: "2026-09-15",
  amount: 200,
  memo: "9 月退佣",
};

function makeStore({
  tradeRecords = [],
  cashDividendRecords = [],
  tradePlans = [],
  discounts = [],
}: {
  tradeRecords?: TradeRecord[];
  cashDividendRecords?: CashDividendRecord[];
  tradePlans?: TradePlan[];
  discounts?: HandlingFeeDiscount[];
}) {
  const initial = configureStore({ reducer }).getState();
  return configureStore({
    reducer,
    preloadedState: {
      ...initial,
      tradeRecord: { ...initial.tradeRecord, tradeRecords, hasLoaded: true },
      cashDividend: { ...initial.cashDividend, cashDividendRecords, hasLoaded: true },
      tradePlan: { ...initial.tradePlan, tradePlans, hasLoaded: true },
      handlingFeeDiscount: {
        ...initial.handlingFeeDiscount,
        handlingFeeDiscountRecords: discounts,
        hasLoaded: true,
      },
    },
  });
}

let currentPath = "";

function LocationCapture(): null {
  currentPath = useLocation().pathname;
  return null;
}

function renderPages(
  path: string,
  viewport: Viewport,
  store: ReturnType<typeof makeStore>,
  extra?: React.ReactNode,
) {
  mockViewport(viewport);
  render(
    <Provider store={store}>
      <TestRouter initialEntries={[path]}>
        <LocationCapture />
        <Routes>
          <Route path="/records" element={<Records />} />
          <Route
            path="/records/trade/:recordId/edit"
            element={<TradeRecordEditRoute />}
          />
          <Route
            path="/records/cash-dividend/:recordId/edit"
            element={<CashDividendRecordEditRoute />}
          />
          <Route path="/plans" element={<Plans />} />
          <Route path="/plans/:planId/edit" element={<TradePlanEditRoute />} />
          <Route path="/handling-fee" element={<HandlingFee />} />
          <Route
            path="/handling-fee/discounts/new"
            element={<HandlingFeeDiscountCreateRoute />}
          />
          <Route
            path="/handling-fee/discounts/:discountId/edit"
            element={<HandlingFeeDiscountEditRoute />}
          />
        </Routes>
        {extra}
      </TestRouter>
    </Provider>,
  );
}

const listRow = (name: RegExp): HTMLElement => screen.getByRole("button", { name });

// A row opens its editor once its ripple ends.
async function openFromRow(name: RegExp): Promise<void> {
  await user.click(listRow(name));
  endRipples();
}
const rowTexts = (): string[] =>
  Array.from(document.querySelectorAll("[data-scroll-anchor]")).map((row) =>
    (row.textContent ?? "").replace(/\s/g, ""),
  );

/**
 * Sends the requests from here on through the real API layer to a backend it cannot
 * reach (ACCT-R18's 「連不上後端」), so the layer reports the failure as it would.
 */
function cutOffBackend(store: ReturnType<typeof makeStore>): void {
  Api.connectStore(store.dispatch);
  stubFetch("network-error");
  sendRequest.mockImplementation(sendRequestThroughFetch);
}

const toastTypes = (store: ReturnType<typeof makeStore>): string[] =>
  store.getState().toast.toasts.map((toast) => toast.type);

async function replaceValue(input: HTMLInputElement, value: string): Promise<void> {
  await user.clear(input);
  await user.type(input, value);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 21, 12));
  window.localStorage.clear();
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/search")) {
      return { data: [{ sid: "2330", name: "台積電" }] };
    }
    return {};
  });
});

test("[REC-R11.1] opens the edit page from a row in the narrow layout", async () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );

  await openFromRow(/2330台積電買進/u);

  expect(currentPath).toBe("/records/trade/1/edit");
  expect(screen.getByRole("heading", { name: "編輯交易紀錄" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(summaryOf("股票")).toContain("2330 台積電");
  expect(summaryOf("交易日期")).toContain("2024/3/1（五）");
  expect(summaryOf("成交")).toContain("買進・1 張 × 600 元");
  expect(summaryOf("費用與稅")).toContain("855 元");
});

test("shows no delete button on a row in the wide layout", async () => {
  // The row keeps no room for a delete button; see the rationale under REC-R9.
  renderPages("/records", DESKTOP, makeStore({ tradeRecords: [tradeRecord2330] }));
  const row = listRow(/2330台積電買進/u);

  await user.hover(row);
  expect(screen.queryByRole("button", { name: /刪除/u })).not.toBeInTheDocument();

  // Tab past the page's controls before the list, such as the search box.
  for (let presses = 0; presses < 10 && document.activeElement !== row; presses += 1) {
    await user.tab();
  }
  expect(row).toHaveFocus();
  expect(screen.queryByRole("button", { name: /刪除/u })).not.toBeInTheDocument();
});

test("[REC-R9.2] deletes a cash dividend on the edit page in the narrow layout", async () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ cashDividendRecords: [cashDividend2330] }),
  );

  await openFromRow(/2330台積電股利/u);
  expect(currentPath).toBe("/records/cash-dividend/4/edit");
  await user.click(screen.getByRole("button", { name: "刪除現金股利" }));
  const dialog = await screen.findByRole("dialog", { name: "刪除現金股利？" });
  await user.click(within(dialog).getByRole("button", { name: "刪除現金股利" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(currentPath).toBe("/records");
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("cash-dividends/4", "delete");
});

test("[REC-R9.3] deletes a trade record from the editor window", async () => {
  renderPages("/records", DESKTOP, makeStore({ tradeRecords: [tradeRecord2330] }));

  await openFromRow(/2330台積電買進/u);
  const editor = screen.getByRole("dialog");
  await user.click(within(editor).getByRole("button", { name: "刪除交易紀錄" }));

  const dialog = await screen.findByRole("dialog", { name: "刪除交易紀錄？" });
  expect(
    within(dialog).getByText(
      "刪除後，這筆紀錄會從投資績效、持股，以及費用與稅的統計中移除。",
    ),
  ).toBeInTheDocument();
  await user.click(within(dialog).getByRole("button", { name: "刪除交易紀錄" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("trade-records/1", "delete");
});

test("[REC-R9.4] keeps the confirmation open when deleting fails", async () => {
  const store = makeStore({ tradeRecords: [tradeRecord2330] });
  renderPages("/records", DESKTOP, store);

  await openFromRow(/2330台積電買進/u);
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "刪除交易紀錄" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "刪除交易紀錄？" });
  cutOffBackend(store);
  await user.click(within(dialog).getByRole("button", { name: "刪除交易紀錄" }));
  await settle();

  expect(toastTypes(store)).toEqual(["error"]);
  expect(screen.getByRole("dialog", { name: "刪除交易紀錄？" })).toBeInTheDocument();
  expect(rowTexts()).toHaveLength(1);
});

test.each([
  ["narrow", PHONE_PORTRAIT],
  ["wide", DESKTOP],
])(
  "closes only the confirmation on Back after deleting fails (%s)",
  async (_layout, viewport) => {
    const store = makeStore({ tradeRecords: [tradeRecord2330] });
    renderPages("/records", viewport, store);
    await openFromRow(/2330台積電買進/u);
    await settle();
    await user.click(screen.getByRole("button", { name: "刪除交易紀錄" }));
    const dialog = await screen.findByRole("dialog", { name: "刪除交易紀錄？" });
    cutOffBackend(store);
    await user.click(within(dialog).getByRole("button", { name: "刪除交易紀錄" }));
    await settle();

    await pressBack();
    await settle();

    expect(screen.queryByRole("dialog", { name: "刪除交易紀錄？" })).toBeNull();
    expect(screen.getByRole("button", { name: "刪除交易紀錄" })).toBeInTheDocument();
  },
);

test.each([
  ["narrow", PHONE_PORTRAIT],
  ["wide", DESKTOP],
])(
  "keeps the confirmation open and busy while it deletes, and deletes once (%s)",
  async (_layout, viewport) => {
    let answerDelete = (_response: object): void => {};
    renderPages("/records", viewport, makeStore({ tradeRecords: [tradeRecord2330] }));
    await openFromRow(/2330台積電買進/u);
    await settle();
    await user.click(screen.getByRole("button", { name: "刪除交易紀錄" }));
    const dialog = await screen.findByRole("dialog", { name: "刪除交易紀錄？" });
    const deleteButton = within(dialog).getByRole("button", { name: "刪除交易紀錄" });
    expect(deleteButton).not.toHaveAttribute("aria-busy");
    sendRequest.mockClear().mockImplementation(
      () =>
        new Promise((resolve) => {
          answerDelete = resolve;
        }),
    );

    await user.click(deleteButton);
    expect(deleteButton).toHaveAttribute("aria-busy", "true");
    await user.click(deleteButton);
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await user.keyboard("{Escape}");
    await pressBack();
    await settle();
    expect(dialog).toBeInTheDocument();
    expect(sendRequest).toHaveBeenCalledOnce();

    answerDelete({});
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(currentPath).toBe("/records");
    expect(rowTexts()).toEqual([]);
  },
);

test("a tap shows its ripple before the editor opens", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );

  fireEvent.click(listRow(/2330台積電買進/u), { detail: 1, clientX: 10, clientY: 10 });

  expect(document.querySelectorAll("[data-ripple]")).toHaveLength(1);
  expect(currentPath).toBe("/records");
  endRipples();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("with reduced motion, a tap opens the editor at once without a ripple", () => {
  renderPages(
    "/records",
    { ...PHONE_PORTRAIT, prefersReducedMotion: true },
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );

  fireEvent.click(listRow(/2330台積電買進/u), { detail: 1, clientX: 10, clientY: 10 });

  expect(document.querySelector("[data-ripple]")).toBeNull();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("[PLAN-R5.1] adds a plan from the editor window in the wide layout", async () => {
  const sellPlan: TradePlan = {
    ...buyPlan2330,
    id: "8",
    plan_type: "sell",
    target_price: 650,
  };
  sendRequest.mockImplementation(async (endpoint: string, method: string, body) => {
    if (endpoint.startsWith("market/search")) {
      return { data: [{ sid: "2330", name: "台積電" }] };
    }
    if (endpoint === "trade-plans" && method === "post") {
      return { id: "9", company_name: "台積電", ...JSON.parse(body as string) };
    }
    return {};
  });
  const closeEditor = vi.fn();
  renderPages(
    "/plans",
    DESKTOP,
    makeStore({ tradePlans: [sellPlan] }),
    <TradePlanEditor hideModal={closeEditor} />,
  );
  const dialog = screen.getByRole("dialog");

  await user.type(within(dialog).getByRole("combobox"), "2330");
  act(() => {
    vi.advanceTimersByTime(300);
  });
  await user.click(await screen.findByRole("option", { name: /2330/u }));
  await user.click(within(dialog).getByRole("tab", { name: "股" }));
  await user.type(field("目標股數"), "1000");
  await user.type(field("目標價"), "500");
  await user.click(within(dialog).getByRole("button", { name: "新增買進計畫" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));
  await settle();

  expect(closeEditor).toHaveBeenCalled();
  const rows = rowTexts();
  expect(rows).toHaveLength(2);
  expect(
    rows.some(
      (row) =>
        row.includes("買進") && row.includes("1,000股") && row.includes("目標價500"),
    ),
  ).toBe(true);
  expect(rows.some((row) => row.includes("賣出") && row.includes("目標價650"))).toBe(
    true,
  );
});

test("[PLAN-R9.1] edits a plan in the editor window in the wide layout", async () => {
  sendRequest.mockImplementation(async (endpoint: string, method: string, body) =>
    endpoint === "trade-plans/7" && method === "post"
      ? { ...buyPlan2330, ...JSON.parse(body as string) }
      : {},
  );
  renderPages("/plans", DESKTOP, makeStore({ tradePlans: [buyPlan2330] }));

  await openFromRow(/2330/u);
  await replaceValue(field("目標價"), "520");
  expect(currentPath).toBe("/plans");
  await user.click(screen.getByRole("button", { name: "儲存變更" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  // The row's button names it from the content beside it, so the content is read
  // from the row around the button.
  const row = listRow(/2330/u).closest("[data-scroll-anchor]");
  if (!row) throw new Error("The 2330 plan's button has no row around it");
  const targetPrice = getByCombinedText("目標價520", row);
  // DollarSign draws its 「$」 in CSS, which tests do not load (see PLAN-R2.3), so the
  // 「$」 is checked as the DollarSign element right before the number.
  const dollarSign = targetPrice.querySelector(`.${dollarSignStyles.main}`);
  expect(dollarSign).toBeEmptyDOMElement();
  expect(dollarSign?.nextSibling?.textContent).toBe("520");
});

/** Opens 「刪除買賣計畫？」 from the editor window of the 2330 buy plan. */
async function openPlanDeleteConfirmation(): Promise<HTMLElement> {
  await openFromRow(/2330/u);
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "刪除買賣計畫" }),
  );
  return screen.findByRole("dialog", { name: "刪除買賣計畫？" });
}

test("[PLAN-R12.1] opens the delete confirmation from the editor", async () => {
  renderPages("/plans", DESKTOP, makeStore({ tradePlans: [buyPlan2330] }));

  const dialog = await openPlanDeleteConfirmation();

  expect(
    within(dialog).getByText("刪除後，這個目標價提醒不會再出現在買賣計畫中。"),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("button", { name: "刪除買賣計畫" }),
  ).toBeInTheDocument();
  expect(sendRequest.mock.calls.some(([, method]) => method === "delete")).toBe(false);
  expect(rowTexts()).toHaveLength(1);
});

test("[PLAN-R12.2] deletes a plan from the editor window", async () => {
  renderPages("/plans", DESKTOP, makeStore({ tradePlans: [buyPlan2330] }));

  const dialog = await openPlanDeleteConfirmation();
  await user.click(within(dialog).getByRole("button", { name: "刪除買賣計畫" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("trade-plans/7", "delete");
});

test("[PLAN-R12.3] deletes a plan on the edit page in the narrow layout", async () => {
  renderPages("/plans", PHONE_PORTRAIT, makeStore({ tradePlans: [buyPlan2330] }));

  await openFromRow(/2330/u);
  expect(currentPath).toBe("/plans/7/edit");
  await user.click(screen.getByRole("button", { name: "刪除買賣計畫" }));
  const dialog = await screen.findByRole("dialog", { name: "刪除買賣計畫？" });
  await user.click(within(dialog).getByRole("button", { name: "刪除買賣計畫" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(currentPath).toBe("/plans");
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("trade-plans/7", "delete");
});

test("[PLAN-R13.2] keeps the confirmation open when deleting fails", async () => {
  const store = makeStore({ tradePlans: [buyPlan2330] });
  renderPages("/plans", DESKTOP, store);

  const dialog = await openPlanDeleteConfirmation();
  cutOffBackend(store);
  await user.click(within(dialog).getByRole("button", { name: "刪除買賣計畫" }));
  await settle();

  expect(toastTypes(store)).toEqual(["error"]);
  expect(screen.getByRole("dialog", { name: "刪除買賣計畫？" })).toBeInTheDocument();
  expect(rowTexts()).toHaveLength(1);
});

test("[PLAN-R9.2] edits a plan on the edit page in the narrow layout", async () => {
  sendRequest.mockImplementation(async (endpoint: string, method: string, body) =>
    endpoint === "trade-plans/7" && method === "post"
      ? { ...buyPlan2330, ...JSON.parse(body as string) }
      : {},
  );
  renderPages("/plans", PHONE_PORTRAIT, makeStore({ tradePlans: [buyPlan2330] }));

  await openFromRow(/2330/u);
  expect(currentPath).toBe("/plans/7/edit");
  await user.click(within(step("目標")).getByRole("button", { expanded: false }));
  await replaceValue(field("目標價"), "520");
  await user.click(screen.getByRole("button", { name: "儲存變更" }));
  await settle();

  expect(currentPath).toBe("/plans");
  expect(rowTexts()[0]).toContain("520");
});

function mockDiscountRequests(): void {
  sendRequest.mockImplementation(async (endpoint: string, method: string, body) => {
    if (endpoint === "handling-fee/discount" && method === "post") {
      return { id: 99, ...JSON.parse(body as string) };
    }
    if (endpoint.startsWith("handling-fee/discount/") && method === "put") {
      return JSON.parse(body as string);
    }
    return {};
  });
}

// Runs the modal's closing transition and the handling fee's count-up animation.
async function settle(): Promise<void> {
  // One step at a time, because each step of the animation sets the next timer.
  for (let tick = 0; tick < 100; tick++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30);
    });
  }
}

test("[FEE-R5.2] titles a discount without a memo 手續費折讓", () => {
  renderPages(
    "/handling-fee",
    DESKTOP,
    makeStore({
      tradeRecords: [tradeRecordWithFee],
      discounts: [
        septemberDiscount,
        { id: 8, date: "2026-10-21", amount: 300, memo: "" },
      ],
    }),
  );

  expect(rowTexts().sort()).toEqual(
    ["9月退佣2002026-09-15", "手續費折讓3002026-10-21"].sort(),
  );
});

test("[FEE-R7.1] adds a discount in the editor window in the wide layout", async () => {
  mockDiscountRequests();
  renderPages(
    "/handling-fee",
    DESKTOP,
    makeStore({ tradeRecords: [tradeRecordWithFee] }),
  );

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const dialog = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.type(field("備註（選填）"), "9 月退佣");
  await user.click(within(dialog).getByRole("button", { name: "新增折讓紀錄" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(rowTexts()).toEqual(["9月退佣2002026-10-21"]);
  expect(getByCombinedText("累積費用與稅$800")).toBeInTheDocument();
  expect(sendRequest).toHaveBeenCalledWith(
    "handling-fee/discount",
    "post",
    JSON.stringify({ date: "2026-10-21", amount: 200, memo: "9 月退佣" }),
  );
});

test("[FEE-R7.2] adds a discount without a memo on the edit page in the narrow layout", async () => {
  mockDiscountRequests();
  renderPages(
    "/handling-fee",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecordWithFee] }),
  );

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  expect(currentPath).toBe("/handling-fee/discounts/new");
  await user.type(field("折讓金額"), "300");
  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));

  expect(currentPath).toBe("/handling-fee");
  expect(rowTexts()).toEqual(["手續費折讓3002026-10-21"]);
  const [, , body] = sendRequest.mock.calls.find(
    ([endpoint, method]) => endpoint === "handling-fee/discount" && method === "post",
  ) as [string, string, string];
  expect(JSON.parse(body)).toEqual({ date: "2026-10-21", amount: 300, memo: "" });
});

test("[FEE-R9.1] edits a discount amount on the edit page in the narrow layout", async () => {
  mockDiscountRequests();
  renderPages(
    "/handling-fee",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecordWithFee], discounts: [septemberDiscount] }),
  );

  await openFromRow(/9 月退佣/u);
  expect(currentPath).toBe("/handling-fee/discounts/7/edit");
  expect(summaryOf("折讓日期")).toContain("9/15（二）");
  expect(summaryOf("金額與備註")).toContain("200");
  await user.click(within(step("金額與備註")).getByRole("button", { expanded: false }));
  expect(field("備註（選填）")).toHaveValue("9 月退佣");
  await replaceValue(field("折讓金額"), "300");
  await user.click(screen.getByRole("button", { name: "儲存變更" }));
  await settle();

  expect(currentPath).toBe("/handling-fee");
  expect(rowTexts()).toEqual(["9月退佣3002026-09-15"]);
  expect(getByCombinedText("累積費用與稅$700")).toBeInTheDocument();
  expect(sendRequest).toHaveBeenCalledWith(
    "handling-fee/discount/7",
    "put",
    expect.stringContaining('"amount":300'),
  );
});

test("[FEE-R10.1] deletes a discount from the editor window in the wide layout", async () => {
  renderPages(
    "/handling-fee",
    DESKTOP,
    makeStore({ tradeRecords: [tradeRecordWithFee], discounts: [septemberDiscount] }),
  );

  await openFromRow(/9 月退佣/u);
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "刪除折讓紀錄" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "刪除折讓紀錄？" });
  await user.click(within(dialog).getByRole("button", { name: "刪除折讓紀錄" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(rowTexts()).toEqual([]);
  expect(getByCombinedText("累積費用與稅$1,000")).toBeInTheDocument();
  expect(sendRequest).toHaveBeenCalledWith("handling-fee/discount/7", "delete");
});

test("[FEE-R10.2] deletes a discount on the edit page in the narrow layout", async () => {
  renderPages(
    "/handling-fee",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecordWithFee], discounts: [septemberDiscount] }),
  );

  await openFromRow(/9 月退佣/u);
  expect(currentPath).toBe("/handling-fee/discounts/7/edit");
  await user.click(screen.getByRole("button", { name: "刪除折讓紀錄" }));
  const dialog = await screen.findByRole("dialog", { name: "刪除折讓紀錄？" });
  await user.click(within(dialog).getByRole("button", { name: "刪除折讓紀錄" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(currentPath).toBe("/handling-fee");
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("handling-fee/discount/7", "delete");
});

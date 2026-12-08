import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { Provider } from "react-redux";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { TradePlanEditor } from "../../components";
import accountReducer from "../../redux/slices/AccountSlice";
import cashDividendReducer from "../../redux/slices/CashDividendRecordSlice";
import handlingFeeDiscountReducer from "../../redux/slices/HandlingFeeDiscountSlice";
import mainPageReducer from "../../redux/slices/MainPageSlice";
import memoReducer from "../../redux/slices/MemoSlice";
import planUpsellReducer from "../../redux/slices/PlanUpsellSlice";
import settingsPageReducer from "../../redux/slices/SettingsPageSlice";
import stockInfoReducer from "../../redux/slices/StockInfoSlice";
import toastReducer from "../../redux/slices/ToastSlice";
import tradePlanReducer from "../../redux/slices/TradePlanSlice";
import tradeRecordReducer from "../../redux/slices/TradeRecordSlice";
import { endRipples, startAnimation } from "../../testing/animation";
import { TestRouter } from "../../testing/router";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../testing/viewport";
import { stubWorker } from "../../testing/worker";
import type {
  CashDividendRecord,
  HandlingFeeDiscount,
  TradePlan,
  TradeRecord,
} from "../../types";
import Api from "../../utils/api";
import { LONG_PRESS_MIN_DURATION, PRESS_FEEDBACK_DELAY } from "../../utils/touch";
import {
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
vi.mock("echarts-for-react", () => ({ default: () => null }));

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
  grossHandlingFee = 0,
}: {
  tradeRecords?: TradeRecord[];
  cashDividendRecords?: CashDividendRecord[];
  tradePlans?: TradePlan[];
  discounts?: HandlingFeeDiscount[];
  grossHandlingFee?: number;
}) {
  const initial = configureStore({ reducer }).getState();
  return configureStore({
    reducer,
    preloadedState: {
      ...initial,
      tradeRecord: {
        ...initial.tradeRecord,
        tradeRecords,
        grossHandlingFee,
        hasLoaded: true,
      },
      cashDividend: { ...initial.cashDividend, cashDividendRecords, hasLoaded: true },
      tradePlan: { ...initial.tradePlan, tradePlans },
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

const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;
const step = (title: string): HTMLElement =>
  screen.getByRole("region", { name: title });
const summaryOf = (title: string): string =>
  within(step(title)).getByRole("button", { expanded: false }).textContent ?? "";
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

/** Holds a touch on the element for `duration`, then lifts it; returns `touchend`'s result. */
function longPress(element: HTMLElement, duration = LONG_PRESS_MIN_DURATION): boolean {
  fireEvent.touchStart(element, { touches: [{ clientX: 10, clientY: 10 }] });
  act(() => {
    vi.advanceTimersByTime(duration);
  });
  return fireEvent.touchEnd(element);
}

/**
 * Sends the requests from here on through the real API layer to a backend it cannot
 * reach (ACCT-R18's 「連不上後端」), so the layer reports the failure as it would.
 */
function cutOffBackend(store: ReturnType<typeof makeStore>): void {
  Api.connectStore(store.dispatch);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }),
  );
  sendRequest.mockImplementation(sendRequestThroughFetch);
}

const toastTypes = (store: ReturnType<typeof makeStore>): string[] =>
  store.getState().toast.toasts.map((toast) => toast.type);

async function replaceValue(input: HTMLInputElement, value: string): Promise<void> {
  await user.clear(input);
  await user.type(input, value);
}

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });
});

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

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
  expect(summaryOf("成交")).toContain("買進・1 張 × 600 元");
});

test("[REC-R11.2] opens the editor window from a row in the wide layout", async () => {
  renderPages("/records", DESKTOP, makeStore({ tradeRecords: [tradeRecord2330] }));

  await openFromRow(/2330台積電買進/u);

  const dialog = screen.getByRole("dialog");
  expect(
    within(dialog).getByRole("heading", { name: "編輯交易紀錄" }),
  ).toBeInTheDocument();
  expect(field("成交單價")).toHaveValue("600");
  expect(currentPath).toBe("/records");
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

test("[REC-R9.2] deletes a cash dividend by long pressing its row on a phone", async () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ cashDividendRecords: [cashDividend2330] }),
  );
  const row = listRow(/2330台積電股利/u);

  longPress(row);
  await user.click(await screen.findByText("刪除"));

  const dialog = await screen.findByRole("dialog", { name: "刪除現金股利？" });
  expect(within(dialog).getByText("入帳金額").parentElement).toHaveTextContent("1,500");
  await user.click(within(dialog).getByRole("button", { name: "刪除現金股利" }));

  expect(
    screen.queryByRole("dialog", { name: "刪除現金股利？" }),
  ).not.toBeInTheDocument();
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("cash-dividends/4", "delete");
});

test("[REC-R9.3] deletes a trade record from the editor window", async () => {
  // jsdom has no Worker, and deleting recomputes the trade record state in one.
  const initialTradeRecordState = configureStore({ reducer }).getState().tradeRecord;
  stubWorker((tradeRecords) => ({ ...initialTradeRecordState, tradeRecords }));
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
  expect(dialog).toHaveTextContent("買進");
  expect(dialog).toHaveTextContent("1,000 股");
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

test("focuses 編輯 without a focus ring when a long press opens the sheet", () => {
  // Safari takes focus moved without a click for keyboard focus, so the sheet would
  // open with a blue ring around 編輯.
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const focus = vi.spyOn(HTMLElement.prototype, "focus");
  const row = listRow(/2330台積電買進/u);

  longPress(row);

  const editButton = screen.getByRole("button", { name: "編輯" });
  expect(editButton).toHaveFocus();
  expect(focus.mock.contexts.at(-1)).toBe(editButton);
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false });
});

/** Holds a touch on the element until its press ripple starts. */
function pressUntilRipple(element: HTMLElement, clientX = 10, clientY = 10): void {
  fireEvent.touchStart(element, { touches: [{ clientX, clientY }] });
  act(() => {
    vi.advanceTimersByTime(PRESS_FEEDBACK_DELAY);
  });
}

test("a long press's ripple fills the row just as the sheet opens", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);
  vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ x: 0, y: 100, width: 300, height: 80 }),
  );

  pressUntilRipple(row, 10, 110);

  // The animation doubles the ripple, so this width reaches the farthest corner.
  const ripple = document.querySelector<HTMLElement>("[data-ripple]");
  const farthestCorner = Math.hypot(300 - 10, 80 - 10);
  expect(ripple?.style.width).toBe(`${farthestCorner}px`);
  expect(ripple?.style.left).toBe(`${10 - farthestCorner / 2}px`);
  expect(ripple?.style.top).toBe(`${10 - farthestCorner / 2}px`);
  expect(ripple?.style.animationDuration).toBe(
    `${LONG_PRESS_MIN_DURATION - PRESS_FEEDBACK_DELAY}ms`,
  );
});

test("a touch that turns into a scroll drops its ripple", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  pressUntilRipple(row);
  fireEvent.touchMove(row, { touches: [{ clientX: 10, clientY: 80 }] });

  expect(document.querySelector("[data-ripple]")).toBeNull();
});

test("a touch that scrolls at once shows no ripple", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  fireEvent.touchMove(row, { touches: [{ clientX: 10, clientY: 80 }] });
  act(() => {
    vi.advanceTimersByTime(PRESS_FEEDBACK_DELAY);
  });

  expect(document.querySelector("[data-ripple]")).toBeNull();
});

test("a diagonal move past the drag distance is a scroll", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  // Each axis moves less than the drag distance, but the finger moves more.
  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  fireEvent.touchMove(row, { touches: [{ clientX: 18, clientY: 18 }] });
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MIN_DURATION);
  });

  expect(document.querySelector("[data-ripple]")).toBeNull();
  expect(screen.queryByRole("button", { name: "編輯" })).not.toBeInTheDocument();
});

test("a second finger on the row starts no long press", () => {
  // A pinch that starts on a row would otherwise open the sheet halfway through.
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  fireEvent.touchStart(row, {
    touches: [
      { clientX: 10, clientY: 10 },
      { clientX: 60, clientY: 60 },
    ],
  });
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MIN_DURATION);
  });

  expect(document.querySelector("[data-ripple]")).toBeNull();
  expect(screen.queryByRole("button", { name: "編輯" })).not.toBeInTheDocument();
});

test("a touch the browser cancels neither ripples nor opens the sheet", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  pressUntilRipple(row);
  fireEvent.touchCancel(row);
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MIN_DURATION);
  });

  expect(document.querySelector("[data-ripple]")).toBeNull();
  expect(screen.queryByRole("button", { name: "編輯" })).not.toBeInTheDocument();
});

test("a touch with no click, as one that stops a scroll, leaves no ripple", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  // Released after the press ripple starts.
  pressUntilRipple(row);
  fireEvent.touchEnd(row);
  act(() => {
    vi.advanceTimersByTime(PRESS_FEEDBACK_DELAY);
  });
  expect(document.querySelector("[data-ripple]")).toBeNull();

  // Released before it starts.
  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  fireEvent.touchEnd(row);
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MIN_DURATION);
  });
  expect(document.querySelector("[data-ripple]")).toBeNull();

  // The next tap still shows its ripple before the editor opens.
  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  fireEvent.touchEnd(row);
  fireEvent.click(row, { detail: 1, clientX: 10, clientY: 10 });
  expect(document.querySelectorAll("[data-ripple]")).toHaveLength(1);
  expect(currentPath).toBe("/records");
  endRipples();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("with reduced motion, a touch shows no ripple and a tap opens the editor at once", () => {
  renderPages(
    "/records",
    { ...PHONE_PORTRAIT, prefersReducedMotion: true },
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  pressUntilRipple(row);
  expect(document.querySelector("[data-ripple]")).toBeNull();
  fireEvent.touchEnd(row);
  fireEvent.click(row, { detail: 1, clientX: 10, clientY: 10 });

  expect(document.querySelector("[data-ripple]")).toBeNull();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("a long press from a trembling finger still opens the sheet", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  // The finger moves exactly the drag distance.
  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  fireEvent.touchMove(row, { touches: [{ clientX: 16, clientY: 18 }] });
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MIN_DURATION);
  });

  expect(document.querySelector("[data-ripple]")).not.toBeNull();
  expect(screen.getByRole("button", { name: "編輯" })).toBeInTheDocument();
});

test("a quick tap shows a click's own ripple, as the market page does", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  expect(document.querySelector("[data-ripple]")).toBeNull();
  fireEvent.touchEnd(row);
  fireEvent.click(row, { detail: 1, clientX: 10, clientY: 10 });
  act(() => {
    vi.advanceTimersByTime(PRESS_FEEDBACK_DELAY);
  });

  const ripples = document.querySelectorAll<HTMLElement>("[data-ripple]");
  expect(ripples).toHaveLength(1);
  expect(ripples[0].style.animationDuration).toBe("");
  expect(currentPath).toBe("/records");
  endRipples();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("a slow tap takes over the press ripple and opens the editor once it ends", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  pressUntilRipple(row);
  const pressRippleElement = document.querySelector<HTMLElement>("[data-ripple]");
  if (!pressRippleElement) throw new Error("No press ripple");
  startAnimation(pressRippleElement);
  // A quarter of the way to filling the row.
  act(() => {
    vi.advanceTimersByTime((LONG_PRESS_MIN_DURATION - PRESS_FEEDBACK_DELAY) / 4);
  });
  fireEvent.touchEnd(row);
  fireEvent.click(row, { detail: 1, clientX: 10, clientY: 10 });

  // The ripple grows the rest of the way, from the size it reached, as fast as a
  // click's own ripple.
  const ripples = document.querySelectorAll<HTMLElement>("[data-ripple]");
  expect(ripples).toHaveLength(1);
  expect(ripples[0].style.getPropertyValue("--ripple-start-scale")).toBe("0.5");
  expect(ripples[0].style.animationDuration).toBe("calc(var(--duration-base) * 0.75)");
  expect(currentPath).toBe("/records");
  endRipples();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("a tap held past its ripple opens the editor at once", () => {
  renderPages(
    "/records",
    PHONE_PORTRAIT,
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  pressUntilRipple(row);
  endRipples();
  fireEvent.touchEnd(row);
  fireEvent.click(row, { detail: 1, clientX: 10, clientY: 10 });

  expect(document.querySelector("[data-ripple]")).toBeNull();
  expect(currentPath).toBe("/records/trade/1/edit");
});

test("[REC-R11.3] opens the editor once for a long press on a tablet", () => {
  renderPages(
    "/records",
    { width: 768, height: 1024, canHover: false },
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  const touchEnd = longPress(row, 1000);

  // A canceled touchend keeps the browser from also sending a click.
  expect(touchEnd).toBe(false);
  const dialogs = screen.getAllByRole("dialog");
  expect(dialogs).toHaveLength(1);
  expect(
    within(dialogs[0]).getByRole("heading", { name: "編輯交易紀錄" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("編輯", { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByText("刪除", { exact: true })).not.toBeInTheDocument();
});

test("a long press that turns into a scroll opens nothing on a tablet", () => {
  // Without this, lifting the finger after scrolling the list would open an editor.
  renderPages(
    "/records",
    { width: 768, height: 1024, canHover: false },
    makeStore({ tradeRecords: [tradeRecord2330] }),
  );
  const row = listRow(/2330台積電買進/u);

  fireEvent.touchStart(row, { touches: [{ clientX: 10, clientY: 10 }] });
  act(() => {
    vi.advanceTimersByTime(LONG_PRESS_MIN_DURATION);
  });
  fireEvent.touchMove(row, { touches: [{ clientX: 10, clientY: 80 }] });
  fireEvent.touchEnd(row);

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
  expect(rowTexts()[0]).toContain("520");
});

test("[PLAN-R12.1] opens the delete confirmation by long pressing a plan on a phone", async () => {
  renderPages("/plans", PHONE_PORTRAIT, makeStore({ tradePlans: [buyPlan2330] }));
  const row = listRow(/2330/u);

  longPress(row);
  await user.click(await screen.findByText("刪除"));

  const dialog = await screen.findByRole("dialog", { name: "刪除買賣計畫？" });
  expect(
    within(dialog).getByText("刪除後，這個目標價提醒不會再出現在買賣計畫中。"),
  ).toBeInTheDocument();
  expect(dialog).toHaveTextContent("2330 台積電");
  expect(within(dialog).getByText("目標價").parentElement).toHaveTextContent("500");
  expect(within(dialog).getByText("類型").parentElement).toHaveTextContent("買進");
  expect(within(dialog).getByText("股數").parentElement).toHaveTextContent("1,000 股");
  expect(
    within(dialog).getByRole("button", { name: "刪除買賣計畫" }),
  ).toBeInTheDocument();
  expect(sendRequest.mock.calls.some(([, method]) => method === "delete")).toBe(false);
  expect(rowTexts()).toHaveLength(1);
});

/** Opens 「刪除買賣計畫？」 from the editor window of the 2330 buy plan. */
async function openPlanDeleteConfirmation(): Promise<HTMLElement> {
  await openFromRow(/2330/u);
  await user.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "刪除買賣計畫" }),
  );
  return screen.findByRole("dialog", { name: "刪除買賣計畫？" });
}

test("[PLAN-R12.2] deletes a plan from the editor window", async () => {
  renderPages("/plans", DESKTOP, makeStore({ tradePlans: [buyPlan2330] }));

  const dialog = await openPlanDeleteConfirmation();
  await user.click(within(dialog).getByRole("button", { name: "刪除買賣計畫" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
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
      grossHandlingFee: 1000,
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
  renderPages("/handling-fee", DESKTOP, makeStore({ grossHandlingFee: 1000 }));

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const dialog = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.type(field("備註（選填）"), "9 月退佣");
  await user.click(within(dialog).getByRole("button", { name: "新增折讓紀錄" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(rowTexts()).toEqual(["9月退佣2002026-10-21"]);
  expect(screen.getByText("累積費用與稅").nextElementSibling).toHaveTextContent("800");
  expect(sendRequest).toHaveBeenCalledWith(
    "handling-fee/discount",
    "post",
    JSON.stringify({ date: "2026-10-21", amount: 200, memo: "9 月退佣" }),
  );
});

test("[FEE-R7.2] adds a discount without a memo on the edit page in the narrow layout", async () => {
  mockDiscountRequests();
  renderPages("/handling-fee", PHONE_PORTRAIT, makeStore({ grossHandlingFee: 1000 }));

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
    makeStore({ grossHandlingFee: 1000, discounts: [septemberDiscount] }),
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
  expect(screen.getByText("累積費用與稅").nextElementSibling).toHaveTextContent("700");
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
    makeStore({ grossHandlingFee: 1000, discounts: [septemberDiscount] }),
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
  expect(screen.getByText("累積費用與稅").nextElementSibling).toHaveTextContent(
    "1,000",
  );
  expect(sendRequest).toHaveBeenCalledWith("handling-fee/discount/7", "delete");
});

test("[FEE-R10.2] deletes a discount on the edit page in the narrow layout", async () => {
  renderPages(
    "/handling-fee",
    PHONE_PORTRAIT,
    makeStore({ grossHandlingFee: 1000, discounts: [septemberDiscount] }),
  );

  await openFromRow(/9 月退佣/u);
  await user.click(screen.getByRole("button", { name: "刪除折讓紀錄" }));
  const dialog = await screen.findByRole("dialog", { name: "刪除折讓紀錄？" });
  await user.click(within(dialog).getByRole("button", { name: "刪除折讓紀錄" }));
  await settle();

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(currentPath).toBe("/handling-fee");
  expect(rowTexts()).toEqual([]);
  expect(sendRequest).toHaveBeenCalledWith("handling-fee/discount/7", "delete");
});

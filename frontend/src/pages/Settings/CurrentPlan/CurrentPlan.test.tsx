import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";

import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { renderInApp } from "../../../testing/appEnvironment";
import { getByCombinedText } from "../../../testing/combinedText";
import {
  type FetchStub,
  type Responder,
  stubFetch,
  TOO_MANY_REQUESTS,
} from "../../../testing/fetch";
import { getCurrentLocation } from "../../../testing/router";
import { switchToTimeZoneWestOfUtc } from "../../../testing/timeZone";
import { mockViewport, PHONE_PORTRAIT } from "../../../testing/viewport";
import type { SubscriptionEntitlements } from "../../../types";
import CurrentPlan from "./CurrentPlan";

const PLAN_PAGE_PATH = "/settings/current-plan";
const PRICES = { month: 65, year: 700 };
const ECPAY_CHECKOUT_URL = "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5";

const STANDARD_QUOTA: SubscriptionEntitlements["quota"] = {
  monthly_records: null,
  monthly_trade_plans: null,
  holdings: null,
  favorites: null,
};
const FREE_QUOTA: SubscriptionEntitlements["quota"] = {
  monthly_records: 20,
  monthly_trade_plans: 10,
  holdings: 10,
  favorites: 10,
};
const NO_USAGE: SubscriptionEntitlements["usage"] = {
  monthly_records: 0,
  monthly_trade_plans: 0,
  holdings: 0,
  favorites: 0,
};

// The times the scenarios name, in Taiwan time as the backend writes them.
const PERIOD_END = "2026-11-21T10:00:00+08:00";
const ENDED_PERIOD_END = "2026-10-21T10:00:00+08:00";
const PAST_PERIOD_END = "2026-09-21T10:00:00+08:00";

const WHITELIST_SUMMARY = [
  "Standard",
  "使用中",
  "行情更新",
  "約每 30 秒",
  "額度",
  "交易紀錄與現金股利、買賣計畫不限筆數，持股與關注的股票不限檔數",
];

const unsubscribed = (): SubscriptionEntitlements => ({
  plan: "free",
  status: "canceled",
  billing_interval: "month",
  trial_ends_at: "2026-09-12T10:00:00+08:00",
  current_period_ends_at: null,
  next_period_ends_at: null,
  cancel_at_period_end: false,
  is_current_period_active: false,
  is_awaiting_renewal: false,
  ended_by_failed_renewal: false,
  is_whitelisted: false,
  market_refresh_interval_seconds: 600,
  quota: FREE_QUOTA,
  usage: NO_USAGE,
});

const standard = (
  fields: Partial<SubscriptionEntitlements>,
): SubscriptionEntitlements => ({
  ...unsubscribed(),
  plan: "standard",
  market_refresh_interval_seconds: 30,
  quota: STANDARD_QUOTA,
  ...fields,
});

const trialing = (): SubscriptionEntitlements =>
  standard({ status: "trialing", trial_ends_at: PERIOD_END });

const autoRenewing = (
  fields: Partial<SubscriptionEntitlements> = {},
): SubscriptionEntitlements =>
  standard({
    status: "active",
    current_period_ends_at: PERIOD_END,
    is_current_period_active: true,
    ...fields,
  });

const stopped = (): SubscriptionEntitlements =>
  autoRenewing({ cancel_at_period_end: true });

const awaitingRenewal = (): SubscriptionEntitlements =>
  standard({
    status: "active",
    current_period_ends_at: ENDED_PERIOD_END,
    next_period_ends_at: PERIOD_END,
    is_awaiting_renewal: true,
  });

// The subscription was stopped and its period ended a minute ago, before the daily
// job marks it unsubscribed.
const stoppedAndEnded = (): SubscriptionEntitlements => ({
  ...unsubscribed(),
  status: "active",
  current_period_ends_at: ENDED_PERIOD_END,
  cancel_at_period_end: true,
});

const previouslySubscribed = (): SubscriptionEntitlements => ({
  ...unsubscribed(),
  current_period_ends_at: PAST_PERIOD_END,
});

const whitelisted = (
  subscription: SubscriptionEntitlements,
): SubscriptionEntitlements => ({
  ...subscription,
  plan: "standard",
  market_refresh_interval_seconds: 30,
  quota: STANDARD_QUOTA,
  is_whitelisted: true,
});

const user = userEvent.setup();

beforeEach(() => {
  mockViewport(PHONE_PORTRAIT);
});

type CheckoutStatus = "pending" | "paid" | "failed" | "expired" | null;

const answerSubscription = (
  subscription: SubscriptionEntitlements,
  lastCheckoutStatus: CheckoutStatus = null,
): Responder => ({
  body: { subscription, prices: PRICES, last_checkout_status: lastCheckoutStatus },
});

function renderPlanPage(responder: Responder, path: string): FetchStub {
  const backend = stubFetch();
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "billing/subscription", responder);
  renderInApp([{ path: PLAN_PAGE_PATH, element: <CurrentPlan /> }], {
    initialPath: path,
  });
  return backend;
}

/** The loading view has the same block titles, but no text in them. */
async function waitForPlanLoaded(): Promise<void> {
  await waitFor(() => expect(getBlockContent("目前方案")).toHaveTextContent(/\S/));
}

async function openPlanPage(
  subscription: SubscriptionEntitlements,
  path = PLAN_PAGE_PATH,
  lastCheckoutStatus: CheckoutStatus = null,
): Promise<FetchStub> {
  const backend = renderPlanPage(
    answerSubscription(subscription, lastCheckoutStatus),
    path,
  );
  await waitForPlanLoaded();
  return backend;
}

// A block can sit behind an open dialog, which hides the page from the accessibility tree.
function queryBlockTitle(title: string): HTMLElement | null {
  return screen.queryByRole("heading", { name: title, level: 2, hidden: true });
}

function queryBlock(title: string): HTMLElement | null {
  return queryBlockTitle(title)?.parentElement ?? null;
}

function getBlock(title: string): HTMLElement {
  const block = queryBlock(title);
  if (block === null) throw new Error(`No block ${title}`);
  return block;
}

function getBlockContent(title: string): HTMLElement {
  const content = queryBlockTitle(title)?.nextElementSibling;
  if (!(content instanceof HTMLElement)) throw new Error(`No content in ${title}`);
  return content;
}

function getTexts(container: Element): string[] {
  return [...container.querySelectorAll("*")]
    .filter((element) => element.children.length === 0)
    .map((element) => element.textContent?.trim() ?? "")
    .filter((text) => text !== "");
}

function getPlanOptions(): string[] {
  return within(getBlock("方案選擇"))
    .getAllByRole("button")
    .map((button) => button.textContent ?? "");
}

function expectPlanOptions(): void {
  const options = getPlanOptions();
  expect(options).toHaveLength(2);
  expect(options[0]).toMatch(/^月繳NT\$65(?!\d)/);
  expect(options[1]).toMatch(/^年繳(推薦)?NT\$700(?!\d)/);
}

function getNotice(): HTMLElement {
  return screen.getByRole("status");
}

function isAtTopOfPage(element: HTMLElement): boolean {
  return element.parentElement?.firstElementChild === element;
}

function expectNoticeAtTopOfPage(text: string): void {
  const notice = getNotice();
  expect(notice).toHaveTextContent(text);
  expect(isAtTopOfPage(notice)).toBe(true);
}

async function openStopDialog(): Promise<HTMLElement> {
  await user.click(
    within(getBlock("訂閱管理")).getByRole("button", { name: "停止自動續訂" }),
  );
  return await screen.findByRole("dialog", { name: "停止 Standard 自動續訂？" });
}

async function stopAutoRenewal(
  backend: FetchStub,
  subscriptionAfterStop: SubscriptionEntitlements,
): Promise<void> {
  backend.on("post", "billing/subscription/cancel", {
    body: { subscription: subscriptionAfterStop },
  });
  const dialog = await openStopDialog();
  await user.click(within(dialog).getByRole("button", { name: "停止自動續訂" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

test("[BILL-R1.1, BILL-R12.4] keeps Standard without the quota block or plan choices after auto-renewal stops", async () => {
  await openPlanPage(stopped());

  expect(getBlockContent("目前方案")).toHaveTextContent(/^Standard/);
  expect(queryBlock("額度使用")).not.toBeInTheDocument();
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
});

test("[BILL-R1.6, BILL-R12.9] keeps Standard without the quota block or plan choices in the waiting period", async () => {
  await openPlanPage(awaitingRenewal());

  expect(getBlockContent("目前方案")).toHaveTextContent(/^Standard/);
  expect(queryBlock("額度使用")).not.toBeInTheDocument();
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
});

test("[BILL-R2.1, BILL-R12.1] shows the trial and its end date with the plan choices", async () => {
  await openPlanPage(trialing());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Standard/);
  expect(within(content).getByText("試用中")).toBeInTheDocument();
  expect(getByCombinedText("試用至2026/11/21", content)).toBeInTheDocument();
  expectPlanOptions();
});

test("[BILL-R10.1, BILL-R14.1, BILL-R12.3] shows the monthly price and the next charge date while auto-renewing", async () => {
  await openPlanPage(autoRenewing());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Standard/);
  expect(within(content).getByText("月繳")).toBeInTheDocument();
  expect(within(content).getByText("NT$65/月")).toBeInTheDocument();
  expect(getByCombinedText("下次扣款日2026/11/21", content)).toBeInTheDocument();
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
});

test("[BILL-R10.2] shows until when a stopped subscription lasts", async () => {
  await openPlanPage(stopped());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Standard/);
  expect(getByCombinedText("有效至2026/11/21", content)).toBeInTheDocument();
  expect(
    within(content).getByText(
      "目前方案可使用至 2026/11/21。到期後會切換為 Free，不會再自動扣款。",
    ),
  ).toBeInTheDocument();
});

// BILL-R10.3 and BILL-R12.5 unsubscribed, BILL-R10.4 and BILL-R12.6 trialing,
// BILL-R10.6 stopped, BILL-R10.10 in the waiting period.
test.each([
  ["unsubscribed", previouslySubscribed()],
  ["trialing", trialing()],
  ["stopped", stopped()],
  ["awaiting renewal", awaitingRenewal()],
])(
  "[BILL-R10.3, BILL-R10.4, BILL-R10.6, BILL-R10.10, BILL-R12.5, BILL-R12.6] shows a whitelisted user only the whitelist summary (%s)",
  async (_state, subscription) => {
    await openPlanPage(whitelisted(subscription));

    expect(getTexts(getBlockContent("目前方案"))).toEqual(WHITELIST_SUMMARY);
    expect(queryBlock("方案選擇")).not.toBeInTheDocument();
  },
);

test("[BILL-R10.7, BILL-R23.6] shows a whitelisted user's auto-renewal as for a paying user", async () => {
  await openPlanPage(whitelisted(autoRenewing()));

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Standard/);
  expect(within(content).getByText("月繳")).toBeInTheDocument();
  expect(within(content).getByText("NT$65/月")).toBeInTheDocument();
  expect(getByCombinedText("下次扣款日2026/11/21", content)).toBeInTheDocument();
  expect(
    within(getBlock("訂閱管理")).getByRole("button", { name: "停止自動續訂" }),
  ).toBeInTheDocument();
});

test("[BILL-R10.8] marks the ended period's end as the charge date in the waiting period", async () => {
  await openPlanPage(awaitingRenewal());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Standard/);
  expect(within(content).getByText("月繳")).toBeInTheDocument();
  expect(within(content).getByText("NT$65/月")).toBeInTheDocument();
  expect(getByCombinedText("扣款日2026/10/21", content)).toBeInTheDocument();
  expect(
    within(content).getByText("正在確認本期的扣款結果，確認前仍可使用 Standard 方案。"),
  ).toBeInTheDocument();
});

test("[BILL-R10.9] shows Free without a date to a user who subscribed before", async () => {
  await openPlanPage(previouslySubscribed());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Free/);
  expect(within(content).queryByText("有效至")).not.toBeInTheDocument();
  expect(content.textContent).not.toMatch(/\d{4}\/\d{2}\/\d{2}/);
});

const FAILED_RENEWAL_NOTE =
  "上一期的扣款沒有成功，自動續訂已經結束。重新訂閱即可恢復 Standard 方案。";

test("[BILL-R10.11, BILL-R22.2] explains that the last charge failed", async () => {
  await openPlanPage({ ...previouslySubscribed(), ended_by_failed_renewal: true });

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Free/);
  expect(within(content).getByText(FAILED_RENEWAL_NOTE)).toBeInTheDocument();
  expectPlanOptions();
});

test("[BILL-R10.12, BILL-R10.13, BILL-R12.2] does not explain a failed charge once the subscription ended otherwise", async () => {
  await openPlanPage(previouslySubscribed());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Free/);
  expect(within(content).queryByText(FAILED_RENEWAL_NOTE)).not.toBeInTheDocument();
  expectPlanOptions();
});

test("[BILL-R22.6] shows only the whitelist summary after a whitelisted user's charge failed", async () => {
  await openPlanPage(
    whitelisted({ ...previouslySubscribed(), ended_by_failed_renewal: true }),
  );

  expect(getTexts(getBlockContent("目前方案"))).toEqual(WHITELIST_SUMMARY);
  expect(queryBlock("訂閱管理")).not.toBeInTheDocument();
});

test("[BILL-R11.1] lists the usage and limit of each Free quota", async () => {
  await openPlanPage({
    ...unsubscribed(),
    usage: { monthly_records: 7, monthly_trade_plans: 3, holdings: 2, favorites: 4 },
  });

  const block = getBlock("額度使用");
  expect(getByCombinedText("交易與股利本月 7 / 20", block)).toBeInTheDocument();
  expect(getByCombinedText("買賣計畫本月 3 / 10", block)).toBeInTheDocument();
  expect(getByCombinedText(/^持股(.*\s)?2 \/ 10$/, block)).toBeInTheDocument();
  expect(getByCombinedText(/^關注(.*\s)?4 \/ 10$/, block)).toBeInTheDocument();
});

test.each([
  ["BILL-R4.1", 1, "本月 1 / 20"],
  ["BILL-R4.2", 20, "本月 20 / 20"],
])(
  "[BILL-R4.1, BILL-R4.2] shows the monthly records counted this month (%s)",
  async (_id, monthlyRecords, expected) => {
    await openPlanPage({
      ...unsubscribed(),
      usage: { ...NO_USAGE, monthly_records: monthlyRecords, holdings: 1 },
    });

    expect(
      getByCombinedText(`交易與股利${expected}`, getBlock("額度使用")),
    ).toBeInTheDocument();
  },
);

test("[BILL-R12.8, BILL-R24.1] shows Free and the plan choices once a stopped period ends", async () => {
  await openPlanPage(stoppedAndEnded());

  const content = getBlockContent("目前方案");
  expect(content).toHaveTextContent(/^Free/);
  expect(within(content).queryByText("有效至")).not.toBeInTheDocument();
  expect(queryBlock("額度使用")).toBeInTheDocument();
  expectPlanOptions();
});

/**
 * Sets the clock to `isoTime` in a time zone west of UTC, where a time just after
 * midnight in Taiwan still falls on the day before.
 */
function setClock(isoTime: string): void {
  switchToTimeZoneWestOfUtc();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(isoTime));
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

async function choosePlan(interval: "月繳" | "年繳"): Promise<HTMLElement> {
  await user.click(
    within(getBlock("方案選擇")).getByRole("button", {
      name: new RegExp(`^${interval}`),
    }),
  );
  return await screen.findByRole("dialog", { name: "確認訂閱 Standard" });
}

test("[BILL-R13.1] confirms a monthly subscription with its next charge date", async () => {
  setClock("2026-10-21T00:30:00+08:00");
  await openPlanPage(unsubscribed());

  const dialog = await choosePlan("月繳");

  expect(getByCombinedText("付款週期月繳", dialog)).toBeInTheDocument();
  expect(getByCombinedText("每期金額NT$65", dialog)).toBeInTheDocument();
  expect(getByCombinedText("下次扣款日2026/11/21", dialog)).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "關閉" })).toBeInTheDocument();
  expect(
    within(dialog).getByRole("button", { name: "前往綠界付款" }),
  ).toBeInTheDocument();
});

test("[BILL-R13.3] puts the next charge date on the last day of a shorter month", async () => {
  setClock("2027-01-31T00:30:00+08:00");
  await openPlanPage(unsubscribed());

  const dialog = await choosePlan("月繳");

  expect(getByCombinedText("下次扣款日2027/02/28", dialog)).toBeInTheDocument();
});

test("[BILL-R13.4] confirms a yearly subscription with its next charge date", async () => {
  setClock("2026-10-21T00:30:00+08:00");
  await openPlanPage(unsubscribed());

  const dialog = await choosePlan("年繳");

  expect(getByCombinedText("付款週期年繳", dialog)).toBeInTheDocument();
  expect(getByCombinedText("每期金額NT$700", dialog)).toBeInTheDocument();
  expect(getByCombinedText("下次扣款日2027/10/21", dialog)).toBeInTheDocument();
});

/** Stands in for the browser leaving for ECPay, which jsdom cannot do. */
function captureCheckoutForms(): HTMLFormElement[] {
  const submittedForms: HTMLFormElement[] = [];
  const submit = vi
    .spyOn(HTMLFormElement.prototype, "submit")
    .mockImplementation(function (this: HTMLFormElement) {
      submittedForms.push(this);
    });
  onTestFinished(() => {
    submit.mockRestore();
    for (const form of submittedForms) form.remove();
  });
  return submittedForms;
}

async function goToEcpay(backend: FetchStub): Promise<HTMLFormElement[]> {
  const submittedForms = captureCheckoutForms();
  backend.on("post", "billing/subscription", {
    body: {
      action_url: ECPAY_CHECKOUT_URL,
      params: { MerchantTradeNo: "S123", TotalAmount: 65, CheckMacValue: "MAC" },
    },
  });
  const dialog = await choosePlan("月繳");
  await user.click(within(dialog).getByRole("button", { name: "前往綠界付款" }));
  await waitFor(() => expect(submittedForms).toHaveLength(1));
  return submittedForms;
}

test("[BILL-R13.2] posts ECPay's checkout form to ECPay", async () => {
  const backend = await openPlanPage(unsubscribed());

  const [form] = await goToEcpay(backend);

  expect(backend.requestsTo("post", "billing/subscription")[0].body).toEqual({
    plan: "standard",
    billing_interval: "month",
  });
  expect(form.method).toBe("post");
  expect(form.action).toBe(ECPAY_CHECKOUT_URL);
  expect(Object.fromEntries(new FormData(form))).toEqual({
    MerchantTradeNo: "S123",
    TotalAmount: "65",
    CheckMacValue: "MAC",
  });
});

test("[BILL-R18.5] stays on the plan page after too many checkouts", async () => {
  const backend = await openPlanPage(unsubscribed());
  const submittedForms = captureCheckoutForms();
  backend.on("post", "billing/subscription", TOO_MANY_REQUESTS);

  const dialog = await choosePlan("月繳");
  await user.click(within(dialog).getByRole("button", { name: "前往綠界付款" }));

  expect(await screen.findByText(TOO_MANY_REQUESTS.body.message)).toBeInTheDocument();
  expect(submittedForms).toEqual([]);
});

test("[BILL-R17.2] lets the user choose a plan again after coming back from ECPay", async () => {
  const backend = await openPlanPage(unsubscribed());
  await goToEcpay(backend);

  // Back from ECPay restores the page from the back/forward cache as it was left.
  act(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });

  // Waits for the plan options of the reloaded plan, which the loading view lacks,
  // since the loading view also hides a dialog that is still open. They are found
  // even behind such a dialog, so that the dialog check below is what fails.
  await waitFor(() =>
    expect(backend.requestsTo("get", "billing/subscription")).toHaveLength(2),
  );
  const options = await screen.findAllByRole("button", {
    name: /^(月繳|年繳)/,
    hidden: true,
  });
  expect(screen.queryByRole("dialog", { name: "確認訂閱 Standard" })).toBeNull();
  expect(options).toHaveLength(2);
  for (const option of options) {
    expect(option).not.toHaveAttribute("aria-busy");
    expect(option).not.toHaveAttribute("aria-disabled");
  }
  // The closed dialog goes back from its history entry, which would close a dialog
  // opened before that.
  await waitFor(() => expect(getCurrentLocation().hash).toBe(""));
  const dialog = await choosePlan("年繳");
  expect(getByCombinedText("付款週期年繳", dialog)).toBeInTheDocument();
});

const ECPAY_RETURN_NOTICE = "若已完成付款，系統會在收到綠界通知後更新方案狀態。";

const ECPAY_RETURN_PATH = `${PLAN_PAGE_PATH}?checkout=ecpay`;
const PAYMENT_SUCCEEDED_NOTICE = "付款成功，Standard 方案已開始自動續訂。";
const PAYMENT_FAILED_NOTICE = "付款沒有成功，請重新付款。";

test("[BILL-R19.1] asks to pay again when the last payment failed", async () => {
  await openPlanPage(trialing(), ECPAY_RETURN_PATH, "failed");

  expectNoticeAtTopOfPage(PAYMENT_FAILED_NOTICE);
  expect(within(getBlockContent("目前方案")).getByText("試用中")).toBeInTheDocument();
});

test("[BILL-R19.2] says the payment succeeded once the subscription renews automatically", async () => {
  await openPlanPage(autoRenewing(), ECPAY_RETURN_PATH, "paid");

  expectNoticeAtTopOfPage(PAYMENT_SUCCEEDED_NOTICE);
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
});

test("[BILL-R19.3] waits for ECPay when the last payment is not settled", async () => {
  await openPlanPage(trialing(), ECPAY_RETURN_PATH, "pending");

  expectNoticeAtTopOfPage(ECPAY_RETURN_NOTICE);
});

test("[BILL-R19.4] waits for ECPay when only an earlier payment failed", async () => {
  await openPlanPage(trialing(), ECPAY_RETURN_PATH, "pending");

  expectNoticeAtTopOfPage(ECPAY_RETURN_NOTICE);
  expect(screen.queryByText(PAYMENT_FAILED_NOTICE)).not.toBeInTheDocument();
});

test("shows no payment notice without coming back from ECPay", async () => {
  await openPlanPage(trialing(), PLAN_PAGE_PATH, "failed");

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("[BILL-R23.1] asks before stopping auto-renewal and says until when Standard lasts", async () => {
  await openPlanPage(autoRenewing());

  const dialog = await openStopDialog();

  expect(
    within(dialog).getByText((_, element) =>
      element?.tagName === "P"
        ? element.textContent ===
          "Standard 權益會保留至 2026/11/21。到期後會切換為 Free。"
        : false,
    ),
  ).toBeInTheDocument();
  expect(within(dialog).getByText("到期後會發生什麼？")).toBeInTheDocument();
  expect(
    within(dialog).queryByText("你可以在到期前重新啟用自動續訂。"),
  ).not.toBeInTheDocument();
  expect(within(dialog).queryByText("可以告訴我們原因嗎？")).not.toBeInTheDocument();
  expect(
    within(dialog)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["保留自動續訂", "停止自動續訂"]);
});

test("[BILL-R23.2] reports until when Standard lasts once auto-renewal stops", async () => {
  const backend = await openPlanPage(autoRenewing());

  await stopAutoRenewal(backend, stopped());

  expectNoticeAtTopOfPage("已停止自動續訂，Standard 權益會保留到 2026/11/21。");
  expect(
    within(getBlock("訂閱管理")).queryByRole("button", { name: "停止自動續訂" }),
  ).not.toBeInTheDocument();
});

test("[BILL-R23.3, BILL-R23.13] keeps the dialog open with ECPay's error when stopping fails", async () => {
  const backend = await openPlanPage(autoRenewing());
  backend.on("post", "billing/subscription/cancel", {
    status: 502,
    body: { message: "綠界暫時無法處理，請稍後再試。" },
  });

  const dialog = await openStopDialog();
  await user.click(within(dialog).getByRole("button", { name: "停止自動續訂" }));

  expect(
    await within(dialog).findByText("綠界暫時無法處理，請稍後再試。"),
  ).toBeInTheDocument();
  expect(dialog).toBeInTheDocument();
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
  expect(
    getByCombinedText("下次扣款日2026/11/21", getBlockContent("目前方案")),
  ).toBeInTheDocument();
});

const WHITELIST_STOP_DESCRIPTION = "停止後不會再自動扣款。";

test("[BILL-R23.7] tells a whitelisted user only that no more charges will follow", async () => {
  await openPlanPage(whitelisted(autoRenewing()));

  const dialog = await openStopDialog();

  expect(within(dialog).getByText(WHITELIST_STOP_DESCRIPTION)).toBeInTheDocument();
  expect(within(dialog).queryByText(/Standard 權益會保留至/)).not.toBeInTheDocument();
  expect(within(dialog).queryByText("到期後會發生什麼？")).not.toBeInTheDocument();
  expect(
    within(dialog)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["保留自動續訂", "停止自動續訂"]);
});

test("[BILL-R23.8] tells a whitelisted user that no more charges will follow once auto-renewal stops", async () => {
  const backend = await openPlanPage(whitelisted(autoRenewing()));

  await stopAutoRenewal(backend, whitelisted(stopped()));

  expectNoticeAtTopOfPage("已停止自動續訂，之後不會再扣款。");
  expect(queryBlock("訂閱管理")).not.toBeInTheDocument();
});

test("[BILL-R23.9] says in the waiting period that Standard lasts only if this period was paid", async () => {
  await openPlanPage(awaitingRenewal());

  const dialog = await openStopDialog();

  expect(
    within(dialog).getByText(
      "停止後不會再自動扣款。如果本期已經扣款成功，Standard 權益會保留到 2026/11/21；如果沒有，會立刻切換為 Free 方案。",
    ),
  ).toBeInTheDocument();
  expect(within(dialog).queryByText(/Standard 權益會保留至/)).not.toBeInTheDocument();
  expect(within(dialog).getByText("到期後會發生什麼？")).toBeInTheDocument();
});

test("[BILL-R23.10] reports the next period's end when the waiting period's charge had succeeded", async () => {
  const backend = await openPlanPage(awaitingRenewal());

  await stopAutoRenewal(backend, stopped());

  expectNoticeAtTopOfPage("已停止自動續訂，Standard 權益會保留到 2026/11/21。");
  expect(
    getByCombinedText("有效至2026/11/21", getBlockContent("目前方案")),
  ).toBeInTheDocument();
});

test("[BILL-R23.11] reports Free and offers the plans when the waiting period's charge had failed", async () => {
  const backend = await openPlanPage(awaitingRenewal());

  await stopAutoRenewal(backend, {
    ...unsubscribed(),
    current_period_ends_at: ENDED_PERIOD_END,
  });

  expectNoticeAtTopOfPage("已停止自動續訂，目前方案是 Free。");
  expect(getBlockContent("目前方案")).toHaveTextContent(/^Free/);
  expectPlanOptions();
});

test.each([
  ["BILL-R23.16", "a paying user", awaitingRenewal()],
  ["BILL-R23.12", "a whitelisted user", whitelisted(awaitingRenewal())],
])(
  "[BILL-R23.12, BILL-R23.16] offers to stop auto-renewal in the waiting period (%s: %s)",
  async (_id, _user, subscription) => {
    await openPlanPage(subscription);

    const block = getBlock("訂閱管理");
    expect(
      within(block).getByText("本期的扣款結果還在確認中。停止後不會再自動扣款。"),
    ).toBeInTheDocument();
    expect(
      within(block).getByRole("button", { name: "停止自動續訂" }),
    ).toBeInTheDocument();
  },
);

test("[BILL-R23.15] tells a whitelisted user that no more charges will follow once stopped in the waiting period", async () => {
  const backend = await openPlanPage(whitelisted(awaitingRenewal()));

  await stopAutoRenewal(
    backend,
    whitelisted({ ...unsubscribed(), current_period_ends_at: ENDED_PERIOD_END }),
  );

  expectNoticeAtTopOfPage("已停止自動續訂，之後不會再扣款。");
  expect(queryBlock("訂閱管理")).not.toBeInTheDocument();
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
});

test("[BILL-R23.17] tells a whitelisted user in the waiting period only that no more charges will follow", async () => {
  await openPlanPage(whitelisted(awaitingRenewal()));

  const dialog = await openStopDialog();

  expect(within(dialog).getByText(WHITELIST_STOP_DESCRIPTION)).toBeInTheDocument();
  expect(within(dialog).queryByText(/如果本期已經扣款成功/)).not.toBeInTheDocument();
  expect(within(dialog).queryByText("到期後會發生什麼？")).not.toBeInTheDocument();
});

const LOAD_FAILURE = "暫時無法取得方案資料，請稍後再試。";

async function openFailingPlanPage(path = PLAN_PAGE_PATH): Promise<FetchStub> {
  const backend = renderPlanPage(
    { status: 500, body: { message: "Server Error" } },
    path,
  );
  await screen.findByText(LOAD_FAILURE);
  return backend;
}

function getPageTexts(): string[] {
  const page = screen.getByRole("alert").parentElement;
  if (page === null) throw new Error("No plan page");
  return getTexts(page);
}

test("[BILL-R28.1] shows only the load failure and the retry button", async () => {
  await openFailingPlanPage();

  expect(getPageTexts()).toEqual([LOAD_FAILURE, "重試"]);
  expect(screen.getByRole("button", { name: "重試" })).toBeInTheDocument();
  expect(queryBlock("目前方案")).not.toBeInTheDocument();
});

test("[BILL-R28.2] shows the plan once the retry succeeds", async () => {
  const backend = await openFailingPlanPage();
  backend.on("get", "billing/subscription", answerSubscription(trialing()));

  await user.click(screen.getByRole("button", { name: "重試" }));

  await waitForPlanLoaded();
  expect(within(getBlockContent("目前方案")).getByText("試用中")).toBeInTheDocument();
});

test("[BILL-R28.3] keeps the payment notice above the load failure when coming back from ECPay", async () => {
  await openFailingPlanPage(ECPAY_RETURN_PATH);

  expect(getPageTexts()).toEqual([ECPAY_RETURN_NOTICE, LOAD_FAILURE, "重試"]);
  expect(isAtTopOfPage(getNotice())).toBe(true);
});

test("[BILL-R28.4] says the payment succeeded once the retry loads the plan", async () => {
  const backend = await openFailingPlanPage(ECPAY_RETURN_PATH);
  backend.on("get", "billing/subscription", answerSubscription(autoRenewing(), "paid"));

  await user.click(screen.getByRole("button", { name: "重試" }));

  await waitForPlanLoaded();
  expectNoticeAtTopOfPage(PAYMENT_SUCCEEDED_NOTICE);
  expect(queryBlock("目前方案")).toBeInTheDocument();
  expect(queryBlock("方案選擇")).not.toBeInTheDocument();
});

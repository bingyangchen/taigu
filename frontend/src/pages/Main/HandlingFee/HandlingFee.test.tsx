import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BarSeriesOption } from "echarts";
import { beforeEach, expect, test, vi } from "vitest";

import { createRecord } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { getChartOption, getRenderedChartOptions } from "../../../testing/chart";
import { getByCombinedText } from "../../../testing/combinedText";
import { type FetchStub, TOO_MANY_REQUESTS } from "../../../testing/fetch";
import { stubAppBackend, waitForMainStartup } from "../../../testing/mainStartup";
import { getCurrentPath } from "../../../testing/router";
import {
  DEVICE_CLOCKS,
  DEVICE_TIME_ZONES,
  setTaiwanTime,
  switchTimeZone,
} from "../../../testing/timeZone";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../../testing/viewport";
import type { HandlingFeeDiscount, TradeRecord } from "../../../types";

// The dashboard's market widgets send market requests of their own.
vi.mock("../../../components/MarketIndexSummary/MarketIndexSummary", () => ({
  default: () => null,
}));
vi.mock("../../../components/MarketValuePieChart/MarketValuePieChart", () => ({
  default: () => null,
}));
vi.mock(
  "../../../components/SimpleCashInvestedLineChart/SimpleCashInvestedLineChart",
  () => ({ default: () => null }),
);

const user = userEvent.setup();

beforeEach(() => {
  // Only the date is fake, so the page's animations and transitions still run.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 21, 12));
});

function trade(id: number, handlingFee: number, dealTime = "2026-08-03"): TradeRecord {
  return {
    id,
    deal_time: dealTime,
    sid: "2330",
    company_name: "台積電",
    deal_price: 100,
    deal_quantity: 1,
    handling_fee: handlingFee,
  };
}

/**
 * Answers as the backend does for a Free plan user with `trades` and `discounts` (in
 * the order the backend sends them) and nothing else. Call it once per test.
 */
function answerRecords(
  trades: TradeRecord[],
  discounts: HandlingFeeDiscount[] = [],
): FetchStub {
  const backend = stubAppBackend({ loggedInAs: TEST_ACCOUNT });
  backend.on("get", "trade-records", {
    body: { last_revision: 1, updates: trades, deletes: [], is_full_snapshot: true },
  });
  backend.on("get", "handling-fee/discount", { body: { data: discounts } });
  return backend;
}

async function openPage(path: string, viewport: Viewport = DESKTOP) {
  mockViewport(viewport);
  const router = renderApp(path);
  await waitForMainStartup();
  return router;
}

const feeCard = (): HTMLElement => screen.getByRole("link", { name: /^費用與稅\(-\)/ });

/** The discount rows, each named by its title, amount and date. */
const getDiscountRows = (): HTMLElement[] =>
  screen.queryAllByRole("button", { name: /\d{4}-\d{2}-\d{2}$/u });

function expectDiscountRows(names: RegExp[]): void {
  const rows = getDiscountRows();
  expect(rows).toHaveLength(names.length);
  rows.forEach((row, index) => expect(row).toHaveAccessibleName(names[index]));
}

const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;

function getBars(): { months: unknown[]; fees: unknown[] } {
  const option = getChartOption();
  return {
    months: (option.xAxis as { data: unknown[] }).data,
    fees: (option.series as BarSeriesOption[])[0].data as unknown[],
  };
}

test("[FEE-R1.1] the card and the page show the net handling fee", async () => {
  const trades = [trade(1, 20), trade(2, 30)];
  const newTrade = trade(3, 25);
  const backend = answerRecords(trades, [
    { id: 1, date: "2026-08-03", amount: 15, memo: "" },
  ]);

  const router = await openPage("/");

  expect(getByCombinedText("費用與稅(-)$35")).toBe(feeCard());

  await user.click(feeCard());
  endRipples();
  expect(getCurrentPath()).toBe("/handling-fee");
  await waitFor(() => expect(getByCombinedText("累積費用與稅$35")).toBeInTheDocument());

  await act(() => router.navigate("/"));
  backend.on("post", "trade-records", { body: newTrade });
  await act(() =>
    store.dispatch(
      createRecord({
        sid: "2330",
        deal_time: "2026-08-03",
        deal_price: 100,
        deal_quantity: 1,
        handling_fee: 25,
      }),
    ),
  );
  await waitFor(() => expect(getByCombinedText("費用與稅(-)$60")).toBe(feeCard()));
});

test("[FEE-R2.1] nets the discounts of a month against its trades", async () => {
  answerRecords(
    [
      trade(1, 20, "2026-09-03"),
      trade(2, 30, "2026-09-18"),
      trade(3, 40, "2026-10-05"),
    ],
    [{ id: 1, date: "2026-09-20", amount: 15, memo: "" }],
  );

  await openPage("/handling-fee");

  expect(getBars()).toEqual({ months: ["2026/09", "2026/10"], fees: [35, 40] });
});

test.each(DEVICE_CLOCKS)(
  "[FEE-R3.1] leaves out the months before the one 182 days ago ($timeZone, $time in Taiwan)",
  async ({ timeZone, time }) => {
    switchTimeZone(timeZone);
    setTaiwanTime(`2026-10-21T${time}`);
    answerRecords([trade(1, 20, "2026-03-15"), trade(2, 20, "2026-04-15")]);

    await openPage("/handling-fee");

    expect(screen.getByRole("tab", { name: "6M" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(getBars()).toEqual({ months: ["2026/04"], fees: [20] });
  },
);

test.each(DEVICE_TIME_ZONES)(
  "[FEE-R3.2] counts the 1st of the month 182 days ago (%s)",
  async (timeZone) => {
    switchTimeZone(timeZone);
    setTaiwanTime("2026-10-21T10:00");
    answerRecords([trade(1, 20, "2026-04-01")]);

    await openPage("/handling-fee");

    expect(screen.getByRole("tab", { name: "6M" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(getBars()).toEqual({ months: ["2026/04"], fees: [20] });
  },
);

test("[FEE-R2.2] draws a negative bar when the discount exceeds the fee", async () => {
  answerRecords(
    [trade(1, 20, "2026-09-03")],
    [{ id: 1, date: "2026-09-20", amount: 50, memo: "" }],
  );

  await openPage("/handling-fee");

  expect(getBars()).toEqual({ months: ["2026/09"], fees: [-30] });
  expect(
    screen.queryByRole("button", { name: "新增交易紀錄" }),
  ).not.toBeInTheDocument();
});

test("[FEE-R4.1] asks for trade records before drawing the chart", async () => {
  answerRecords([]);

  await openPage("/handling-fee");

  // The total counts up from 0, so it shows 0 before the records load too. Once they
  // have loaded the net handling fee is 0, and the total has nothing left to count.
  expect(store.getState().tradeRecord).toMatchObject({
    hasLoaded: true,
    tradeRecords: [],
  });
  expect(getByCombinedText("累積費用與稅$0")).toBeInTheDocument();
  expect(getRenderedChartOptions()).toEqual([]);

  await user.click(screen.getByRole("button", { name: "新增交易紀錄" }));
  expect(await screen.findByRole("dialog", { name: "新增交易紀錄" })).toBeVisible();
});

test("[FEE-R6.1] lists the discounts in the order the backend sends them", async () => {
  // The backend sends the newest date first, and the later one first on the same date.
  answerRecords(
    [trade(1, 100)],
    [
      { id: 3, date: "2026-09-15", amount: 10, memo: "C" },
      { id: 1, date: "2026-09-15", amount: 10, memo: "B" },
      { id: 2, date: "2026-09-01", amount: 10, memo: "A" },
    ],
  );

  await openPage("/handling-fee");

  expectDiscountRows([/^C.*2026-09-15$/u, /^B.*2026-09-15$/u, /^A.*2026-09-01$/u]);
});

test("[FEE-R11.1] leaves an unchanged edit page without asking", async () => {
  answerRecords([trade(1, 100)]);
  await openPage("/handling-fee", PHONE_PORTRAIT);
  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  expect(getCurrentPath()).toBe("/handling-fee/discounts/new");

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增折讓紀錄" })).toBeInTheDocument();
});

test("[FEE-R11.2] asks before leaving an edit page with an amount", async () => {
  const backend = answerRecords([trade(1, 100)]);
  await openPage("/handling-fee", PHONE_PORTRAIT);
  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  await user.type(field("折讓金額"), "200");

  await user.click(screen.getByRole("button", { name: "返回" }));

  const dialog = await screen.findByRole("dialog", { name: "捨棄變更？" });
  expect(dialog).toHaveTextContent("離開後，尚未送出的內容不會被儲存。");
  await user.click(within(dialog).getByRole("button", { name: "捨棄變更" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
  await waitFor(() =>
    expect(
      getByCombinedText("券商退還的手續費記在這裡，會從累積費用與稅扣掉。"),
    ).toBeInTheDocument(),
  );
  expect(backend.requestsTo("post", "handling-fee/discount")).toEqual([]);
});

test("[FEE-R12.1] shows that the discount to edit is missing", async () => {
  answerRecords([trade(1, 100)]);
  await openPage("/handling-fee/discounts/999999/edit", PHONE_PORTRAIT);

  expect(
    screen.getByText("找不到這筆資料，可能已經被刪除或尚未載入完成。"),
  ).toBeInTheDocument();
  expect(screen.queryAllByRole("textbox")).toEqual([]);

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
});

test("[FEE-R13.1] adds a discount after the Free plan's quota runs out", async () => {
  // The user is on the Free plan; the backend checks the quota, and its test shows it
  // accepts the discount once the quota has run out.
  const backend = answerRecords([trade(1, 1000)]);
  backend.on("post", "handling-fee/discount", {
    body: { id: 9, date: "2026-10-21", amount: 200, memo: "" },
  });
  await openPage("/handling-fee");

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const editor = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.click(within(editor).getByRole("button", { name: "新增折讓紀錄" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expectDiscountRows([/^手續費折讓.*200.*2026-10-21$/u]);
});

test("[FEE-R17.1] keeps the editor and the list when the backend cannot be reached", async () => {
  const backend = answerRecords([trade(1, 1000)]);
  backend.on("post", "handling-fee/discount", "network-error");
  await openPage("/handling-fee");

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const editor = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.type(field("備註（選填）"), "9 月退佣");
  await user.click(within(editor).getByRole("button", { name: "新增折讓紀錄" }));

  const toasts = within(document.getElementById("toast-root") as HTMLElement);
  expect(await toasts.findByRole("alert", { hidden: true })).toBeInTheDocument();
  expect(editor).toBeInTheDocument();
  expect(field("折讓金額")).toHaveValue("200");
  expect(field("備註（選填）")).toHaveValue("9 月退佣");
  expect(getDiscountRows()).toEqual([]);
});

test("[REC-R30.4] keeps the editor and the list when too many discounts were added", async () => {
  const backend = answerRecords([trade(1, 1000)]);
  backend.on("post", "handling-fee/discount", TOO_MANY_REQUESTS);
  await openPage("/handling-fee");

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const editor = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.click(within(editor).getByRole("button", { name: "新增折讓紀錄" }));

  const toasts = within(document.getElementById("toast-root") as HTMLElement);
  expect(await toasts.findByRole("alert", { hidden: true })).toHaveTextContent(
    TOO_MANY_REQUESTS.body.message,
  );
  expect(editor).toBeInTheDocument();
  expect(field("折讓金額")).toHaveValue("200");
});

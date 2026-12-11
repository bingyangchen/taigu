import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BarSeriesOption } from "echarts";
import { beforeEach, expect, test, vi } from "vitest";

import { createRecord } from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { stubLoginState, TEST_ACCOUNT } from "../../../testing/account";
import { endRipples } from "../../../testing/animation";
import { renderApp } from "../../../testing/app";
import { getChartOption, getRenderedChartOptions } from "../../../testing/chart";
import { type FetchStub, stubFetch } from "../../../testing/fetch";
import { getCurrentPath } from "../../../testing/router";
import {
  DESKTOP,
  mockViewport,
  PHONE_PORTRAIT,
  type Viewport,
} from "../../../testing/viewport";
import { computeTradeRecordState, stubWorker } from "../../../testing/worker";
import type {
  ComputedTradeRecordState,
  HandlingFeeDiscount,
  TradeRecord,
} from "../../../types";

// The dashboard's market widgets send market requests of their own.
vi.mock("../../../components", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../components")>()),
  MarketIndexSummary: () => null,
  MarketValuePieChart: () => null,
  SimpleCashInvestedLineChart: () => null,
}));

const user = userEvent.setup();

// The worker's state for each number of trade records, which the stub answers with.
let workerStates: { [recordCount: number]: ComputedTradeRecordState } = {};
let backend: FetchStub;

beforeEach(() => {
  // Only the date is fake, so the page's animations and transitions still run.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 21, 12));
  workerStates = {};
  stubWorker((message) => workerStates[(message as TradeRecord[]).length]);
  backend = stubFetch();
  return () => vi.useRealTimers();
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
 * Answers what the logged-in pages read on load as the backend does for a Free plan
 * user with `trades` and `discounts` (in the order the backend sends them) and
 * nothing else.
 */
async function answerRecords(
  trades: TradeRecord[],
  discounts: HandlingFeeDiscount[] = [],
): Promise<void> {
  workerStates[trades.length] = await computeTradeRecordState(trades);
  stubLoginState(backend, TEST_ACCOUNT);
  backend.on("get", "trade-records", {
    body: { last_revision: 1, updates: trades, deletes: [], is_full_snapshot: true },
  });
  backend.on("get", "handling-fee/discount", { body: { data: discounts } });
  for (const endpoint of ["cash-dividends", "favorites", "trade-plans"]) {
    backend.on("get", endpoint, { body: { data: [] } });
  }
  backend.on("get", "market/market-index", { body: { tse: {}, otc: {} } });
  backend.on("get", "market/current-stock-info", { body: {} });
}

/**
 * Opens `path` in the whole app and waits until the records have loaded: the page
 * reads the holdings' prices once it has the trade records.
 */
async function openPage(path: string, viewport: Viewport = DESKTOP) {
  mockViewport(viewport);
  const router = renderApp(path);
  await waitFor(() =>
    expect(backend.requestsTo("get", "market/current-stock-info")).not.toEqual([]),
  );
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

/** The months and the net handling fee of each, as the chart draws them. */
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
  workerStates[3] = await computeTradeRecordState([newTrade, ...trades]);
  await answerRecords(trades, [{ id: 1, date: "2026-08-03", amount: 15, memo: "" }]);

  const router = await openPage("/");

  expect(feeCard()).toHaveTextContent(/\$35$/);

  await user.click(feeCard());
  endRipples();
  expect(router.state.location.pathname).toBe("/handling-fee");
  expect(await screen.findByText("$35")).toBeInTheDocument();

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
  expect(feeCard()).toHaveTextContent(/\$60$/);
});

test("[FEE-R2.1] nets the discounts of a month against its trades", async () => {
  await answerRecords(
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

test("[FEE-R3.1] counts 6M from the 2nd of the month 182 days ago", async () => {
  await answerRecords([trade(1, 20, "2026-03-15"), trade(2, 20, "2026-04-15")]);

  await openPage("/handling-fee");

  expect(screen.getByRole("tab", { name: "6M" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(getBars()).toEqual({ months: ["2026/04"], fees: [20] });
});

test("[FEE-R4.1] asks for trade records before drawing the chart", async () => {
  await answerRecords([]);

  await openPage("/handling-fee");

  expect(screen.getByText("累積費用與稅")).toBeInTheDocument();
  expect(screen.getByText("$0")).toBeInTheDocument();
  expect(
    screen.getByText("費用與稅由交易紀錄產生，請先新增交易紀錄。"),
  ).toBeInTheDocument();
  expect(getRenderedChartOptions()).toEqual([]);
});

test("[FEE-R6.1] lists the discounts in the order the backend sends them", async () => {
  // The backend sends the newest date first, and the later one first on the same date.
  await answerRecords(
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
  await answerRecords([trade(1, 100)]);
  await openPage("/handling-fee", PHONE_PORTRAIT);
  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  expect(getCurrentPath()).toBe("/handling-fee/discounts/new");

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增折讓紀錄" })).toBeInTheDocument();
});

test("[FEE-R11.2] asks before leaving an edit page with an amount", async () => {
  await answerRecords([trade(1, 100)]);
  await openPage("/handling-fee", PHONE_PORTRAIT);
  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  await user.type(field("折讓金額"), "200");

  await user.click(screen.getByRole("button", { name: "返回" }));

  const dialog = await screen.findByRole("dialog", { name: "捨棄變更？" });
  expect(dialog).toHaveTextContent("離開後，尚未送出的內容不會被儲存。");
  await user.click(within(dialog).getByRole("button", { name: "捨棄變更" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
  expect(await screen.findByText("目前沒有折讓紀錄")).toBeInTheDocument();
  expect(backend.requestsTo("post", "handling-fee/discount")).toEqual([]);
});

test("[FEE-R12.1] shows that the discount to edit is missing", async () => {
  await answerRecords([trade(1, 100)]);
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
  await answerRecords([trade(1, 1000)]);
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
  await answerRecords([trade(1, 1000)]);
  backend.on("post", "handling-fee/discount", "network-error");
  await openPage("/handling-fee");

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const editor = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.type(field("備註（選填）"), "9 月退佣");
  await user.click(within(editor).getByRole("button", { name: "新增折讓紀錄" }));

  const toasts = within(document.getElementById("toast-root") as HTMLElement);
  expect(await toasts.findByRole("alert")).toBeInTheDocument();
  expect(editor).toBeInTheDocument();
  expect(field("折讓金額")).toHaveValue("200");
  expect(field("備註（選填）")).toHaveValue("9 月退佣");
  expect(getDiscountRows()).toEqual([]);
});

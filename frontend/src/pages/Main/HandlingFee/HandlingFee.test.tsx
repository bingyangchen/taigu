import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BarSeriesOption } from "echarts";
import { beforeAll, beforeEach, expect, test, vi } from "vitest";

import { ToastList } from "../../../components";
import { fetchAllDiscounts } from "../../../redux/slices/HandlingFeeDiscountSlice";
import {
  createRecord,
  fetchAllTradeRecords,
} from "../../../redux/slices/TradeRecordSlice";
import { store } from "../../../redux/store";
import { endRipples } from "../../../testing/animation";
import { renderInApp } from "../../../testing/appEnvironment";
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
import Dashboard from "../Dashboard/Dashboard";
import {
  HandlingFeeDiscountCreateRoute,
  HandlingFeeDiscountEditRoute,
} from "../EditorRoutes/EditorRoutes";
import HandlingFee from "./HandlingFee";

vi.mock("../../../storage/localDatabase");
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

beforeAll(() => {
  stubWorker((message) => workerStates[(message as TradeRecord[]).length]);
});

beforeEach(() => {
  // Only the date is fake, so the page's animations and transitions still run.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 21, 12));
  workerStates = {};

  // The pages' other reads, such as the dashboard's market data, find nothing.
  backend = stubFetch({ body: {} });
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

/** Puts what the frontend loaded from the backend into the store. */
async function loadRecords(
  trades: TradeRecord[],
  discounts: HandlingFeeDiscount[] = [],
): Promise<void> {
  workerStates[trades.length] = await computeTradeRecordState(trades);
  act(() => {
    store.dispatch(fetchAllTradeRecords.pending("trades", "1"));
    store.dispatch(
      fetchAllTradeRecords.fulfilled(workerStates[trades.length], "trades", "1"),
    );
    store.dispatch(fetchAllDiscounts.pending("discounts"));
    store.dispatch(fetchAllDiscounts.fulfilled(discounts, "discounts"));
  });
}

function renderPages(initialPath: string, viewport: Viewport = DESKTOP) {
  mockViewport(viewport);
  return renderInApp(
    [
      { path: "/", element: <Dashboard /> },
      {
        path: "/handling-fee",
        element: (
          <>
            <HandlingFee />
            <ToastList />
          </>
        ),
      },
      {
        path: "/handling-fee/discounts/new",
        element: <HandlingFeeDiscountCreateRoute />,
      },
      {
        path: "/handling-fee/discounts/:discountId/edit",
        element: <HandlingFeeDiscountEditRoute />,
      },
    ],
    { initialPath },
  );
}

const feeCard = (): HTMLElement => screen.getByRole("link", { name: /^費用與稅\(-\)/ });
const total = (): Element | null => screen.getByText("累積費用與稅").nextElementSibling;
const discountTitles = (): string[] =>
  Array.from(document.querySelectorAll("[data-scroll-anchor]")).map(
    (row) => row.querySelector("span")?.textContent ?? "",
  );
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
  await loadRecords(trades, [{ id: 1, date: "2026-08-03", amount: 15, memo: "" }]);

  const router = renderPages("/");

  expect(feeCard()).toHaveTextContent(/\$35$/);

  await user.click(feeCard());
  endRipples();
  expect(router.state.location.pathname).toBe("/handling-fee");
  await waitFor(() => expect(total()).toHaveTextContent(/^\$35$/));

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
  await loadRecords(
    [
      trade(1, 20, "2026-09-03"),
      trade(2, 30, "2026-09-18"),
      trade(3, 40, "2026-10-05"),
    ],
    [{ id: 1, date: "2026-09-20", amount: 15, memo: "" }],
  );

  renderPages("/handling-fee");

  expect(getBars()).toEqual({ months: ["2026/09", "2026/10"], fees: [35, 40] });
});

test("[FEE-R3.1] counts 6M from the 2nd of the month 182 days ago", async () => {
  await loadRecords([trade(1, 20, "2026-03-15"), trade(2, 20, "2026-04-15")]);

  renderPages("/handling-fee");

  expect(screen.getByRole("tab", { name: "6M" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  expect(getBars()).toEqual({ months: ["2026/04"], fees: [20] });
});

test("[FEE-R4.1] asks for trade records before drawing the chart", async () => {
  await loadRecords([]);

  renderPages("/handling-fee");

  expect(total()).toHaveTextContent(/^\$0$/);
  expect(
    screen.getByText("費用與稅由交易紀錄產生，請先新增交易紀錄。"),
  ).toBeInTheDocument();
  expect(getRenderedChartOptions()).toEqual([]);
});

test("[FEE-R6.1] lists the discounts in the order the backend sends them", async () => {
  await loadRecords([trade(1, 100)]);
  // The backend sends the newest date first, and the later one first on the same date.
  backend.on("get", "handling-fee/discount", {
    body: {
      data: [
        { id: 3, date: "2026-09-15", amount: 10, memo: "C" },
        { id: 1, date: "2026-09-15", amount: 10, memo: "B" },
        { id: 2, date: "2026-09-01", amount: 10, memo: "A" },
      ],
    },
  });
  await act(() => store.dispatch(fetchAllDiscounts()));

  renderPages("/handling-fee");

  expect(discountTitles()).toEqual(["C", "B", "A"]);
});

test("[FEE-R11.1] leaves an unchanged edit page without asking", async () => {
  await loadRecords([trade(1, 100)]);
  renderPages("/handling-fee", PHONE_PORTRAIT);
  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  expect(getCurrentPath()).toBe("/handling-fee/discounts/new");

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "新增折讓紀錄" })).toBeInTheDocument();
});

test("[FEE-R11.2] asks before leaving an edit page with an amount", async () => {
  await loadRecords([trade(1, 100)]);
  renderPages("/handling-fee", PHONE_PORTRAIT);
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
  await loadRecords([trade(1, 100)]);
  renderPages("/handling-fee/discounts/999999/edit", PHONE_PORTRAIT);

  expect(
    screen.getByText("找不到這筆資料，可能已經被刪除或尚未載入完成。"),
  ).toBeInTheDocument();
  expect(screen.queryAllByRole("textbox")).toEqual([]);

  await user.click(screen.getByRole("button", { name: "返回" }));

  await waitFor(() => expect(getCurrentPath()).toBe("/handling-fee"));
});

test("[FEE-R13.1] adds a discount after the Free plan's quota runs out", async () => {
  await loadRecords([trade(1, 1000)]);
  backend.on("post", "handling-fee/discount", {
    body: { id: 9, date: "2026-10-21", amount: 200, memo: "" },
  });
  renderPages("/handling-fee");

  await user.click(screen.getByRole("button", { name: "新增折讓紀錄" }));
  const editor = screen.getByRole("dialog");
  await user.type(field("折讓金額"), "200");
  await user.click(within(editor).getByRole("button", { name: "新增折讓紀錄" }));
  await user.click(await screen.findByRole("button", { name: "完成" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(discountTitles()).toEqual(["手續費折讓"]);
  expect(document.querySelector("[data-scroll-anchor]")).toHaveTextContent("200");
  expect(store.getState().planUpsell).toMatchObject({ isOpen: false });
});

test("[FEE-R17.1] keeps the editor and the list when the backend cannot be reached", async () => {
  await loadRecords([trade(1, 1000)]);
  backend.on("post", "handling-fee/discount", "network-error");
  renderPages("/handling-fee");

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
  expect(discountTitles()).toEqual([]);
});

import { configureStore, createSlice } from "@reduxjs/toolkit";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, beforeEach, expect, type Mock, test, vi } from "vitest";

import dollarSignStyles from "../../components/DollarSign/DollarSign.module.scss";
import { DESKTOP, mockViewport } from "../../testing/viewport";
import type { CashDividendRecord, TradePlan, TradeRecord } from "../../types";
import Api from "../../utils/api";
import Plans from "./Plans/Plans";
import Records from "./Records/Records";

const user = userEvent.setup();

vi.mock("../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
vi.mock("../../storage/localDatabase");
vi.mock("./Details/Details", () => ({ default: () => null }));
vi.mock("../../redux/slices/TradeRecordSlice", () => ({
  createRecord: vi.fn(),
  updateRecord: vi.fn(),
  deleteRecord: vi.fn(),
}));

const sendRequest = Api.sendRequest as Mock;

function makeStore({
  tradeRecords = [],
  cashDividendRecords = [],
  tradePlans = [],
}: {
  tradeRecords?: TradeRecord[];
  cashDividendRecords?: CashDividendRecord[];
  tradePlans?: TradePlan[];
}) {
  const slice = (name: string, initialState: object) =>
    createSlice({ name, initialState, reducers: {} }).reducer;
  return configureStore({
    reducer: {
      tradeRecord: slice("tradeRecord", {
        tradeRecords,
        stockWarehouse: {},
        hasLoaded: true,
        isWaiting: false,
      }),
      cashDividend: slice("cashDividend", {
        cashDividendRecords,
        hasLoaded: true,
        isWaiting: false,
      }),
      tradePlan: slice("tradePlan", { tradePlans, isWaiting: false }),
      stockInfo: slice("stockInfo", { sidStockInfoMap: {} }),
      mainPage: slice("mainPage", { scrollTop: 0, isScrollTopRestored: false }),
    },
  });
}

let renderCount = 0;

function renderWithStore(
  element: React.ReactElement,
  store: ReturnType<typeof makeStore>,
) {
  // A fresh history key per render, so one test's saved search keyword is not
  // restored in the next test.
  renderCount += 1;
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[{ pathname: "/", key: `test-${renderCount}` }]}>
        {element}
      </MemoryRouter>
    </Provider>,
  );
}

beforeAll(() => {
  const observer = class {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
  };
  Object.assign(window, { IntersectionObserver: observer, ResizeObserver: observer });
  mockViewport(DESKTOP);
});

beforeEach(() => {
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/search")) {
      return { data: [{ sid: "2317", name: "鴻海" }] };
    }
    return {};
  });
});

function tradeRecord(
  id: number,
  sid: string,
  company_name: string,
  deal_time: string,
  deal_quantity: number,
  deal_price: number,
  handling_fee: number = 1,
): TradeRecord {
  return { id, sid, company_name, deal_time, deal_quantity, deal_price, handling_fee };
}

function cashDividendRecord(
  id: number,
  sid: string,
  company_name: string,
  deal_time: string,
  cash_dividend: number,
): CashDividendRecord {
  return { id, sid, company_name, deal_time, cash_dividend };
}

function readDayGroups(): { header: string; rows: string[] }[] {
  const compact = (text: string | null | undefined): string =>
    (text ?? "").replace(/\s/g, "");
  return screen
    .getAllByRole("group")
    .map((group) => ({
      header: compact(within(group).getByRole("heading").parentElement?.textContent),
      rows: Array.from(group.querySelectorAll("[data-scroll-anchor]")).map((row) =>
        compact(row.textContent),
      ),
    }));
}

test("[REC-R15.1] lists records newest first under their day headers", () => {
  const store = makeStore({
    tradeRecords: [
      tradeRecord(1, "2330", "台積電", "2024-03-01", 1000, 600),
      tradeRecord(2, "2317", "鴻海", "2024-04-01", 200, 140),
      tradeRecord(3, "2317", "鴻海", "2024-05-02", -200, 150),
    ],
    cashDividendRecords: [cashDividendRecord(4, "2330", "台積電", "2024-07-15", 1500)],
  });
  renderWithStore(<Records />, store);
  expect(
    readDayGroups().map(({ header, rows }) => ({ date: header.slice(0, 10), rows })),
  ).toEqual([
    { date: "2024-07-15", rows: ["2330台積電股利1,500"] },
    { date: "2024-05-02", rows: ["2317鴻海賣出200股×150"] },
    { date: "2024-04-01", rows: ["2317鴻海買進200股×140"] },
    { date: "2024-03-01", rows: ["2330台積電買進1,000股×600"] },
  ]);
});

test("[REC-R15.2] puts a day's trade record above its cash dividend", () => {
  const store = makeStore({
    cashDividendRecords: [cashDividendRecord(1, "2330", "台積電", "2024-07-15", 1500)],
    tradeRecords: [tradeRecord(2, "2330", "台積電", "2024-07-15", 1000, 600)],
  });
  renderWithStore(<Records />, store);
  const groups = readDayGroups();
  expect(groups).toHaveLength(1);
  expect(groups[0].header.startsWith("2024-07-15")).toBe(true);
  expect(groups[0].rows).toEqual(["2330台積電買進1,000股×600", "2330台積電股利1,500"]);
});

test("[REC-R27.1] nets a day's buys against its sells", () => {
  const store = makeStore({
    tradeRecords: [
      tradeRecord(1, "2330", "台積電", "2026-11-25", 3000, 1040, 4446),
      tradeRecord(2, "00878", "國泰永續高股息", "2026-11-25", -5000, 22.35, 494),
    ],
  });
  renderWithStore(<Records />, store);
  expect(readDayGroups()[0].header).toBe(
    "2026-11-25（三）淨買進3,008,250費用與稅4,940",
  );
});

test("[REC-R27.2] shows a day's cash dividends apart from its trades", () => {
  const store = makeStore({
    tradeRecords: [
      tradeRecord(1, "00878", "國泰永續高股息", "2026-11-20", -5000, 22.35, 494),
    ],
    cashDividendRecords: [cashDividendRecord(2, "1216", "統一", "2026-11-20", 1110)],
  });
  renderWithStore(<Records />, store);
  expect(readDayGroups()[0].header).toBe(
    "2026-11-20（五）淨賣出111,750費用與稅494股利1,110",
  );
});

test("[REC-R27.3] shows only the dividends on a day without trades", () => {
  const store = makeStore({
    cashDividendRecords: [cashDividendRecord(1, "2454", "聯發科", "2026-10-21", 2400)],
  });
  renderWithStore(<Records />, store);
  expect(readDayGroups()[0].header).toBe("2026-10-21（三）股利2,400");
});

test("[REC-R27.4] counts a zero-price stock dividend as a net buy of 0", () => {
  const store = makeStore({
    tradeRecords: [tradeRecord(1, "0056", "元大高股息", "2026-10-16", 120, 0, 0)],
  });
  renderWithStore(<Records />, store);
  expect(readDayGroups()[0].header).toBe("2026-10-16（五）淨買進0費用與稅0");
});

test("[REC-R27.5] sums the day's records that are not shown yet", () => {
  let loadMore: (() => void) | undefined;
  const capturingObserver = class {
    public constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      loadMore = () => callback([{ isIntersecting: true }]);
    }
    public observe(): void {}
    public disconnect(): void {}
  };
  vi.stubGlobal("IntersectionObserver", capturingObserver);
  const laterRecords = Array.from({ length: 14 }, (_, index) =>
    cashDividendRecord(
      index + 3,
      "2330",
      "台積電",
      `2026-02-${String(index + 1).padStart(2, "0")}`,
      100,
    ),
  );
  const store = makeStore({
    tradeRecords: [
      tradeRecord(1, "2330", "台積電", "2026-01-02", 1000, 600, 855),
      tradeRecord(2, "2330", "台積電", "2026-01-02", 1000, 600, 855),
    ],
    cashDividendRecords: laterRecords,
  });
  try {
    renderWithStore(<Records />, store);
    const expectedHeader = "2026-01-02（五）淨買進1,200,000費用與稅1,710";
    const groupsBefore = readDayGroups();
    const oldestGroupBefore = groupsBefore[groupsBefore.length - 1];
    expect(oldestGroupBefore.header).toBe(expectedHeader);
    expect(oldestGroupBefore.rows).toHaveLength(1);

    act(() => loadMore?.());
    const oldestGroups = readDayGroups().filter(({ header }) =>
      header.startsWith("2026-01-02"),
    );
    expect(oldestGroups).toHaveLength(1);
    expect(oldestGroups[0].header).toBe(expectedHeader);
    expect(oldestGroups[0].rows).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("[REC-R27.6] shows only the date while searching", async () => {
  const store = makeStore({
    tradeRecords: [
      tradeRecord(1, "00878", "國泰永續高股息", "2026-11-20", -5000, 22.35, 494),
    ],
    cashDividendRecords: [cashDividendRecord(2, "1216", "統一", "2026-11-20", 1110)],
  });
  renderWithStore(<Records />, store);
  await user.type(screen.getByRole("textbox"), "00878");
  const groups = readDayGroups();
  expect(groups).toHaveLength(1);
  expect(groups[0].header).toBe("2026-11-20（五）");
  expect(groups[0].rows).toEqual(["00878國泰永續高股息賣出5,000股×22.35"]);
});

test("[REC-R27.7] rounds each odd-lot deal amount before summing", () => {
  const store = makeStore({
    tradeRecords: [
      tradeRecord(1, "2330", "台積電", "2026-11-26", 1, 10.5, 1),
      tradeRecord(2, "2330", "台積電", "2026-11-26", 1, 10.5, 1),
    ],
  });
  renderWithStore(<Records />, store);
  expect(readDayGroups()[0].header).toBe("2026-11-26（四）淨買進22費用與稅2");
});

test("[PLAN-R2.3] shows a plan's stock, side, quantity and price in its row", () => {
  const store = makeStore({
    tradePlans: [
      {
        id: "1",
        sid: "2330",
        company_name: "台積電",
        plan_type: "buy",
        target_price: 570,
        target_quantity: 1000,
      },
    ],
  });
  const { container } = renderWithStore(<Plans />, store);
  const rows = container.querySelectorAll("[data-scroll-anchor]");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent("2330台積電買賣計畫買進1,000 股目標價570");
  // DollarSign draws its 「$」 in CSS, which tests do not load, so the 「$」 is checked
  // as the DollarSign element right before the price.
  const price = within(rows[0] as HTMLElement).getByText("570");
  expect(price.firstElementChild).toHaveClass(dollarSignStyles.main);
});

test("[PLAN-R4.1] filters buy plans by 買", async () => {
  const store = makeStore({
    tradePlans: [
      {
        id: "1",
        sid: "2330",
        company_name: "台積電",
        plan_type: "buy",
        target_price: 500,
        target_quantity: 1000,
      },
      {
        id: "2",
        sid: "2330",
        company_name: "台積電",
        plan_type: "sell",
        target_price: 650,
        target_quantity: 1000,
      },
    ],
  });
  const { container } = renderWithStore(<Plans />, store);
  await user.type(screen.getByRole("textbox"), "買");
  const rows = container.querySelectorAll("[data-scroll-anchor]");
  expect(rows).toHaveLength(1);
  expect(rows[0]).toHaveTextContent("買進");
});

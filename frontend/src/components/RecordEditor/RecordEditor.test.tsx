import { configureStore, createSlice } from "@reduxjs/toolkit";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { Provider } from "react-redux";
import { afterEach, beforeEach, describe, expect, type Mock, test, vi } from "vitest";

import loadStatusReducer from "../../redux/slices/LoadStatusSlice";
import stockInfo from "../../redux/slices/StockInfoSlice";
import { getByCombinedText } from "../../testing/combinedText";
import { mockNetworkStatus } from "../../testing/network";
import { getCurrentPath, pressBack, TestRouter } from "../../testing/router";
import { makeStockInfo } from "../../testing/stockInfo";
import { DEVICE_CLOCKS, setTaiwanTime, switchTimeZone } from "../../testing/timeZone";
import { dragByTouch } from "../../testing/touch";
import { DESKTOP, mockViewport, PHONE_PORTRAIT } from "../../testing/viewport";
import type {
  CashDividendRecord,
  SecurityType,
  StockInfo,
  TradeRecord,
} from "../../types";
import Api from "../../utils/api";
import CashDividendRecordEditor from "../CashDividendRecordEditor/CashDividendRecordEditor";
import OfflineNotice from "../OfflineNotice/OfflineNotice";
import TradeRecordEditor from "../TradeRecordEditor/TradeRecordEditor";

// No delay between actions, so fake timers do not stall user-event.
const user = userEvent.setup({ delay: null });

vi.mock("../../utils/api", () => ({ default: { sendRequest: vi.fn() } }));
vi.mock("../../storage/localDatabase");
vi.mock("../../pages/Main/Details/Details", () => ({ default: () => null }));

const mockSaveTradeRecord = vi.fn();
const mockSaveCashDividend = vi.fn();
let quotes: { [sid: string]: StockInfo } = {};
let quoteDelays: { [sid: string]: number } = {};

vi.mock("../../redux/slices/TradeRecordSlice", async (importOriginal) => {
  const { createAsyncThunk } =
    await vi.importActual<typeof import("@reduxjs/toolkit")>("@reduxjs/toolkit");
  return {
    ...(await importOriginal<typeof import("../../redux/slices/TradeRecordSlice")>()),
    createRecord: createAsyncThunk("tradeRecord/createRecord", (body: object) =>
      mockSaveTradeRecord("create", body),
    ),
    updateRecord: createAsyncThunk("tradeRecord/updateRecord", (body: object) =>
      mockSaveTradeRecord("update", body),
    ),
    deleteRecord: createAsyncThunk("tradeRecord/deleteRecord", (id: number) =>
      mockSaveTradeRecord("delete", id),
    ),
  };
});
vi.mock("../../redux/slices/CashDividendRecordSlice", async () => {
  const { createAsyncThunk } =
    await vi.importActual<typeof import("@reduxjs/toolkit")>("@reduxjs/toolkit");
  return {
    createRecord: createAsyncThunk("cashDividend/createRecord", (body: object) =>
      mockSaveCashDividend("create", body),
    ),
    updateRecord: createAsyncThunk("cashDividend/updateRecord", (body: object) =>
      mockSaveCashDividend("update", body),
    ),
    deleteRecord: createAsyncThunk("cashDividend/deleteRecord", (id: number) =>
      mockSaveCashDividend("delete", id),
    ),
  };
});

const sendRequest = Api.sendRequest as Mock;

const STOCK_NAMES: { [sid: string]: string } = {
  "2330": "台積電",
  "2317": "鴻海",
  "0050": "元大台灣50",
  "00878": "國泰永續高股息",
  "2454": "聯發科",
  "2412": "中華電",
  "00679B": "元大美債20年",
  "2888": "新光金",
};

/** A quote without a price, so it only carries the security type. */
function typeQuote(sid: string, securityType: SecurityType | null): StockInfo {
  return makeStockInfo({
    sid,
    name: STOCK_NAMES[sid],
    quantity: 0,
    close: 0,
    date: null,
    security_type: securityType,
  });
}

let nextRecordId = 1;

function trade(sid: string, date: string, quantity: number, price = 100): TradeRecord {
  return {
    id: nextRecordId++,
    deal_time: date,
    sid,
    company_name: STOCK_NAMES[sid],
    deal_price: price,
    deal_quantity: quantity,
    handling_fee: 1,
  };
}

function dividend(sid: string, date: string, amount: number): CashDividendRecord {
  return {
    id: nextRecordId++,
    deal_time: date,
    sid,
    company_name: STOCK_NAMES[sid],
    cash_dividend: amount,
  };
}

type RenderOptions = {
  trades?: TradeRecord[];
  dividends?: CashDividendRecord[];
  hasLoaded?: boolean;
  didTradesLoadFail?: boolean;
  stockInfo?: { [sid: string]: StockInfo };
  isNarrow?: boolean;
};

function makeStore(options: RenderOptions) {
  const trades = options.trades ?? [];
  const tradeRecord = createSlice({
    name: "tradeRecord",
    initialState: {
      tradeRecords: trades,
      hasLoaded: options.hasLoaded ?? true,
      didLoadFail: options.didTradesLoadFail ?? false,
    },
    reducers: {
      finishLoading: (state) => {
        state.hasLoaded = true;
      },
    },
  });
  const cashDividend = createSlice({
    name: "cashDividend",
    initialState: {
      cashDividendRecords: options.dividends ?? [],
      hasLoaded: options.hasLoaded ?? true,
    },
    reducers: {},
  });
  return configureStore({
    reducer: {
      loadStatus: loadStatusReducer,
      tradeRecord: tradeRecord.reducer,
      cashDividend: cashDividend.reducer,
      stockInfo,
    },
    preloadedState: {
      stockInfo: {
        ...stockInfo(undefined, { type: "init" }),
        sidStockInfoMap: options.stockInfo ?? {},
      },
    },
  });
}

function renderEditor(element: React.ReactElement, options: RenderOptions = {}) {
  mockViewport(options.isNarrow ? PHONE_PORTRAIT : DESKTOP);
  const store = makeStore(options);
  const utils = render(
    <Provider store={store}>
      <TestRouter>{element}</TestRouter>
    </Provider>,
  );
  return { ...utils, store };
}

function renderTradeEditor(
  options: RenderOptions & {
    record?: TradeRecord;
    defaultSid?: string;
    presentation?: "modal" | "page";
    hideModal?: Mock;
  } = {},
) {
  const hideModal = options.hideModal ?? vi.fn();
  const presentation = options.presentation ?? (options.isNarrow ? "page" : "modal");
  const utils = renderEditor(
    <TradeRecordEditor
      record={options.record}
      defaultSid={options.defaultSid}
      hideModal={hideModal}
      presentation={presentation}
    />,
    options,
  );
  return { ...utils, hideModal };
}

function renderDividendEditor(
  options: RenderOptions & {
    record?: CashDividendRecord;
    presentation?: "modal" | "page";
    hideModal?: Mock;
  } = {},
) {
  const hideModal = options.hideModal ?? vi.fn();
  const utils = renderEditor(
    <CashDividendRecordEditor
      record={options.record}
      hideModal={hideModal}
      presentation={options.presentation ?? (options.isNarrow ? "page" : "modal")}
    />,
    options,
  );
  return { ...utils, hideModal };
}

const stockInput = (): HTMLElement => screen.getByRole("combobox");
const field = (label: string): HTMLInputElement =>
  screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;
const dateInput = (label: string): HTMLInputElement =>
  screen.getByLabelText(label, { selector: "input" }) as HTMLInputElement;
const summary = (): HTMLElement =>
  screen.getByRole("complementary", { name: "這筆紀錄的金額" });

function advance(milliseconds: number): void {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

/** Types a stock ID that the search fails for, until `recover` is called. */
async function failStockSearch(): Promise<{ recover: () => void }> {
  const answer = sendRequest.getMockImplementation();
  let isReachable = false;
  sendRequest.mockImplementation(async (endpoint: string, ...args: unknown[]) => {
    if (endpoint.startsWith("market/search") && !isReachable) throw new Error();
    return answer?.(endpoint, ...args);
  });
  await user.type(stockInput(), "2330");
  advance(300);
  expect(await screen.findByText("目前無法搜尋股票，請稍後再試。")).toBeVisible();
  return {
    recover: () => {
      isReachable = true;
    },
  };
}

async function searchAndSelect(sid: string): Promise<void> {
  await user.click(stockInput());
  await user.type(stockInput(), sid);
  advance(300);

  // The name comes first, so a name ending in digits, such as 元大台灣50, runs into
  // the stock ID.
  const option = await screen.findByRole("option", {
    name: new RegExp(`(^|\\D|${STOCK_NAMES[sid]})${sid}(\\D|$)`),
  });
  await user.click(option);
}

function step(title: string): HTMLElement {
  return screen.getByRole("region", { name: title });
}

const stepSummary = (title: string): string =>
  within(step(title)).getByRole("button", { expanded: false }).textContent ?? "";

async function setUnit(unit: "張" | "股"): Promise<void> {
  const button = within(screen.getByRole("tablist", { name: "股數單位" })).getByRole(
    "tab",
    { name: unit },
  );
  await user.click(button);
}

async function submit(label: RegExp | string): Promise<void> {
  await user.click(screen.getByRole("button", { name: label }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 24, 10, 0));
  window.localStorage.clear();
  quotes = {};
  quoteDelays = {};
  nextRecordId = 1;
  mockSaveTradeRecord.mockReset().mockResolvedValue({});
  mockSaveCashDividend.mockReset().mockResolvedValue({});
  sendRequest.mockReset().mockImplementation(async (endpoint: string) => {
    if (endpoint.startsWith("market/search")) {
      const keyword = decodeURIComponent(endpoint.split("keyword=")[1]);
      return {
        data: Object.entries(STOCK_NAMES)
          .filter(([sid, name]) => sid.startsWith(keyword) || name.includes(keyword))
          .map(([sid, name]) => ({
            sid,
            name,
            ...(sid === "2888" && {
              quantity: 0,
              close: 11.8,
              fluct_price: 0,
              is_delisted: true,
            }),
          })),
      };
    }
    if (endpoint.startsWith("market/company-names")) {
      const sid = decodeURIComponent(endpoint.split("sids=")[1]);
      return { [sid]: STOCK_NAMES[sid] };
    }
    if (endpoint.startsWith("market/current-stock-info")) {
      const sid = endpoint.split("sids=")[1];
      if (quoteDelays[sid]) {
        await new Promise((resolve) => setTimeout(resolve, quoteDelays[sid]));
      }
      if (!quotes[sid]) throw new Error("Failed to fetch");
      return { [sid]: quotes[sid] };
    }
    throw new Error(`Unexpected request: ${endpoint}`);
  });
});

describe("trade record fields", () => {
  test("[REC-R1.1] adds a buy record and shows the saved view", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    fireEvent.change(dateInput("交易日期"), { target: { value: "2024-03-01" } });
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    expect(field("費用與稅")).toHaveValue("855");
    await submit("新增買進紀錄");
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    expect(mockSaveTradeRecord).toHaveBeenCalledWith("create", {
      sid: "2330",
      deal_time: "2024-03-01",
      deal_price: 600,
      deal_quantity: 1000,
      handling_fee: 855,
    });
  });

  test("[MKT-R25.3] records a trade of a delisted stock", async () => {
    renderTradeEditor();
    await searchAndSelect("2888");
    expect(screen.getByRole("button", { name: "新光金2888更換" })).toBeInTheDocument();
    fireEvent.change(dateInput("交易日期"), { target: { value: "2024-03-01" } });
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "11.8");
    await submit("新增買進紀錄");
    expect(await screen.findByText("已新增買進紀錄")).toBeInTheDocument();
    expect(mockSaveTradeRecord).toHaveBeenCalledWith(
      "create",
      expect.objectContaining({ sid: "2888", deal_price: 11.8, deal_quantity: 1000 }),
    );
  });

  test("[REC-R1.2] points at the missing quantity on the narrow page", async () => {
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    await user.type(field("成交單價"), "600");
    await submit("新增買進紀錄");
    expect(within(step("成交")).getByText("請填寫成交股數")).toBeInTheDocument();
    expect(field("成交股數")).toHaveFocus();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  test("[REC-R1.3] records odd lots in shares", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await setUnit("股");
    await user.type(field("成交股數"), "250");
    await user.type(field("成交單價"), "600");
    await submit("新增買進紀錄");
    await screen.findByText("已新增買進紀錄");
    expect(mockSaveTradeRecord.mock.calls[0][1].deal_quantity).toBe(250);
  });

  test("[REC-R1.4] records lots with decimals as shares", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1.5");
    await user.type(field("成交單價"), "600");
    await submit("新增買進紀錄");
    await screen.findByText("已新增買進紀錄");
    expect(mockSaveTradeRecord.mock.calls[0][1].deal_quantity).toBe(1500);
  });

  test("[REC-R1.5, REC-R1.10] converts the quantity when the unit changes", async () => {
    renderTradeEditor();
    await setUnit("股");
    await user.type(field("成交股數"), "1500");
    await setUnit("張");
    expect(field("成交股數")).toHaveValue("1.5");
    await setUnit("股");
    expect(field("成交股數")).toHaveValue("1,500");
  });

  test("[REC-R1.6] remembers the unit of the last added record", async () => {
    const { unmount } = renderTradeEditor();
    await searchAndSelect("2330");
    await setUnit("股");
    await user.type(field("成交股數"), "200");
    await user.type(field("成交單價"), "600");
    await submit("新增買進紀錄");
    await screen.findByText("已新增買進紀錄");
    unmount();
    renderTradeEditor();
    expect(screen.getByRole("tab", { name: "股", selected: true })).toBeInTheDocument();
  });

  test("[REC-R1.7] keeps the remembered unit after an edit", async () => {
    window.localStorage.setItem("record_editor_quantity_unit", "lot");
    const record = trade("2317", "2024-04-01", 200, 150);
    const { unmount } = renderTradeEditor({ record, trades: [record] });
    expect(screen.getByRole("tab", { name: "股", selected: true })).toBeInTheDocument();
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "160");
    await submit("儲存變更");
    await waitFor(() => expect(mockSaveTradeRecord).toHaveBeenCalled());
    unmount();
    renderTradeEditor();
    expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
  });

  test("[REC-R1.8] blocks a date later than today", async () => {
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await user.click(within(step("交易日期")).getByRole("button"));
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-25" } });
    expect(
      within(step("交易日期")).getByText("交易日期不能晚於今天"),
    ).toBeInTheDocument();
    await user.click(within(step("成交")).getByRole("button"));
    await submit("新增買進紀錄");
    expect(within(step("交易日期")).getByText("交易日期不能晚於今天")).toBeVisible();
    expect(dateInput("交易日期")).toBeVisible();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  test("[REC-R1.23] blocks a date that is today east of Taiwan but not in Taiwan", async () => {
    switchTimeZone("Asia/Tokyo");
    setTaiwanTime("2026-11-24T23:30");
    renderTradeEditor();
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-25" } });
    expect(
      within(step("交易日期")).getByText("交易日期不能晚於今天"),
    ).toBeInTheDocument();
  });

  test("[REC-R1.24] starts at Taiwan's date west of Taiwan", async () => {
    switchTimeZone("America/Los_Angeles");
    setTaiwanTime("2026-11-25T08:00");
    renderTradeEditor();
    expect(dateInput("交易日期")).toHaveValue("2026-11-25");
  });

  test.each(DEVICE_CLOCKS)(
    "starts both editors at Taiwan's today, which is not later than today ($timeZone, $time in Taiwan)",
    ({ timeZone, time }) => {
      switchTimeZone(timeZone);
      setTaiwanTime(`2026-11-25T${time}`);
      const { unmount } = renderTradeEditor();
      expect(dateInput("交易日期")).toHaveValue("2026-11-25");
      expect(screen.queryByText("交易日期不能晚於今天")).not.toBeInTheDocument();
      unmount();

      renderDividendEditor();
      expect(dateInput("入帳日期")).toHaveValue("2026-11-25");
      expect(screen.queryByText("入帳日期不能晚於今天")).not.toBeInTheDocument();
    },
  );

  test("[REC-R1.9] rejects zero shares", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await setUnit("股");
    await user.type(field("成交股數"), "0");
    await user.type(field("成交單價"), "600");
    await submit("新增買進紀錄");
    expect(screen.getByText("成交股數要大於 0")).toBeInTheDocument();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  test("lists what is missing when the editor opens", () => {
    renderTradeEditor();
    expect(within(summary()).getByText("還沒填：股票、股數與單價")).toBeInTheDocument();
  });

  test("[REC-R1.11] saves a zero price", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await setUnit("股");
    await user.type(field("成交股數"), "50");
    await user.type(field("成交單價"), "0");
    await submit("新增買進紀錄");
    await screen.findByText("已新增買進紀錄");
    expect(mockSaveTradeRecord.mock.calls[0][1].deal_price).toBe(0);
  });

  test("[REC-R1.12] ignores a fourth decimal of lots", async () => {
    renderTradeEditor();
    await user.type(field("成交股數"), "1.2345");
    expect(field("成交股數")).toHaveValue("1.234");
  });

  test("[REC-R1.13] ignores a decimal point in shares", async () => {
    renderTradeEditor();
    await setUnit("股");
    await user.type(field("成交股數"), "1.");
    expect(field("成交股數")).toHaveValue("1");
  });

  test("[REC-R1.14] ignores a fifth decimal of the price", async () => {
    renderTradeEditor();
    await user.type(field("成交單價"), "1041.66671");
    expect(field("成交單價")).toHaveValue("1,041.6667");
  });

  test("[REC-R1.15] shows whole lots in lots when editing", () => {
    const record = trade("2330", "2024-03-01", 2000);
    renderTradeEditor({ record, trades: [record] });
    expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
    expect(field("成交股數")).toHaveValue("2");
  });

  test("[REC-R1.16] does not save without a handling fee", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await user.clear(field("費用與稅"));
    await submit("新增買進紀錄");
    expect(within(step("費用與稅")).getByText("請填寫費用與稅")).toBeInTheDocument();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  test("[REC-R1.17] selects the stock on Enter without submitting", async () => {
    renderTradeEditor();
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await user.type(stockInput(), "2330");
    advance(300);
    await screen.findByRole("option", { name: /2330/ });
    await user.type(stockInput(), "{Enter}");
    expect(screen.getByRole("button", { name: "台積電2330更換" })).toBeInTheDocument();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  test("leaves the Enter that confirms an IME composition to the input method", async () => {
    // Zhuyin users press Enter to confirm the characters they typed; picking a stock
    // then would fill the field before they finish the keyword.
    renderTradeEditor();
    await user.type(stockInput(), "2330");
    advance(300);
    await screen.findByRole("option", { name: /2330/ });
    fireEvent.keyDown(stockInput(), { key: "Enter", isComposing: true });
    fireEvent.keyDown(stockInput(), { key: "Enter", keyCode: 229 });
    expect(stockInput()).toHaveValue("2330");
  });

  test("moves the highlight to the result under a moving pointer only", async () => {
    // Scrolling the list with an arrow key slides results under a still pointer,
    // which fires mouseenter; following it would move the highlight away from the
    // keyboard.
    renderTradeEditor();
    await user.type(stockInput(), "2");
    advance(300);
    const tsmc = await screen.findByRole("option", { name: /台積電/ });
    const foxconn = screen.getByRole("option", { name: /鴻海/ });
    fireEvent.keyDown(stockInput(), { key: "ArrowDown" });
    const highlightedId = stockInput().getAttribute("aria-activedescendant");
    fireEvent.mouseEnter(highlightedId === tsmc.id ? foxconn : tsmc);
    expect(stockInput()).toHaveAttribute("aria-activedescendant", highlightedId);
    fireEvent.mouseMove(foxconn);
    expect(stockInput()).toHaveAttribute("aria-activedescendant", foxconn.id);
  });

  test("scrolls the highlighted result into view when an arrow key reopens the list", async () => {
    const scrollIntoView = Element.prototype.scrollIntoView as Mock;
    renderTradeEditor();
    await user.type(stockInput(), "2");
    advance(300);
    await screen.findByRole("option", { name: /台積電/ });
    fireEvent.keyDown(stockInput(), { key: "Escape" });
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    scrollIntoView.mockClear();
    fireEvent.keyDown(stockInput(), { key: "ArrowUp" });
    const options = screen.getAllByRole("option");
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(options.at(-1));
  });

  test("[MKT-R20.5] does not save while the search text is not chosen", async () => {
    renderTradeEditor();
    await user.type(stockInput(), "2330");
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    advance(300);
    await submit("新增買進紀錄");
    advance(150);
    expect(screen.getAllByText("請從搜尋結果選擇一檔股票").length).toBeGreaterThan(0);
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  test("[REC-R1.19] starts in lots in a new browser", () => {
    renderTradeEditor();
    expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
  });

  test("[REC-R1.20] keeps a price with more than four decimals", async () => {
    const record = { ...trade("2330", "2024-03-01", 1000), deal_price: 1041.66667 };
    renderTradeEditor({ record, trades: [record] });
    expect(field("成交單價")).toHaveValue("1,041.66667");
    await setUnit("股");
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "1001");
    await submit("儲存變更");
    await waitFor(() => expect(mockSaveTradeRecord).toHaveBeenCalled());
    expect(mockSaveTradeRecord.mock.calls[0][1].deal_price).toBe(1041.66667);
  });

  test("lists quantity and price when only shares are filled", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    expect(within(summary()).getByText("還沒填：股數與單價")).toBeInTheDocument();
  });

  test("lists the fee once it is cleared", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await user.clear(field("費用與稅"));
    expect(within(summary()).getByText("還沒填：費用與稅")).toBeInTheDocument();
  });

  test("[REC-R1.21] saves once when the button is pressed twice", async () => {
    let finishSave: (value: object) => void = () => {};
    mockSaveTradeRecord.mockImplementation(
      () => new Promise((resolve) => (finishSave = resolve)),
    );
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await submit("新增買進紀錄");
    expect(screen.getByRole("button", { name: "新增買進紀錄" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await submit("新增買進紀錄");
    await act(async () => finishSave({}));
    await screen.findByText("已新增買進紀錄");
    expect(mockSaveTradeRecord).toHaveBeenCalledTimes(1);
  });
});

test("deleting from the editor does not submit the form", async () => {
  const record = trade("2330", "2024-03-01", 1000, 600);
  renderTradeEditor({ record, trades: [record] });
  await user.click(screen.getByRole("button", { name: "刪除交易紀錄" }));
  expect(screen.getByText("刪除交易紀錄？")).toBeInTheDocument();
  expect(mockSaveTradeRecord).not.toHaveBeenCalled();
});

test("cancels deleting from the editor when the user goes Back", async () => {
  const record = trade("2330", "2024-03-01", 1000, 600);
  const { hideModal } = renderTradeEditor({ record, trades: [record] });
  advance(0); // The editor's window pushes its history entry on the next task.
  await user.click(screen.getByRole("button", { name: "刪除交易紀錄" }));
  expect(screen.getByText("刪除交易紀錄？")).toBeInTheDocument();

  await pressBack();

  await waitFor(() =>
    expect(screen.queryByText("刪除交易紀錄？")).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("dialog", { name: "編輯交易紀錄" })).toBeInTheDocument();
  expect(hideModal).not.toHaveBeenCalled();
  expect(sendRequest).not.toHaveBeenCalledWith(expect.any(String), "delete");
});

describe("default handling fee", () => {
  const feeStep = (): HTMLElement => step("費用與稅");
  const feeHintText = (): string => feeStep().textContent ?? "";

  test("[REC-R3.1] estimates the buy fee", async () => {
    renderTradeEditor();
    await user.type(field("成交單價"), "50.5");
    await setUnit("股");
    await user.type(field("成交股數"), "1000");
    expect(field("費用與稅")).toHaveValue("71");
  });

  test("[REC-R3.2] estimates the sell fee", async () => {
    renderTradeEditor();
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await user.type(field("成交單價"), "600");
    await setUnit("股");
    await user.type(field("成交股數"), "1000");
    expect(field("費用與稅")).toHaveValue("2,655");
  });

  test("[REC-R3.3] charges at least 1", async () => {
    renderTradeEditor();
    await user.type(field("成交單價"), "10");
    await setUnit("股");
    await user.type(field("成交股數"), "1");
    expect(field("費用與稅")).toHaveValue("1");
  });

  test("[REC-R3.4] keeps a changed fee of an edited record", async () => {
    quotes["2330"] = typeQuote("2330", "stock");
    const record = { ...trade("2330", "2024-03-01", 1000, 600), handling_fee: 20 };
    renderTradeEditor({ record, trades: [record] });
    await act(async () => {});
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "610");
    expect(field("費用與稅")).toHaveValue("20");
    expect(feeHintText()).toContain("試算是 869 元");
    expect(within(feeStep()).getByRole("button", { name: "改回試算" })).toBeVisible();
  });

  async function fillManualFee(): Promise<void> {
    renderTradeEditor();
    await user.type(field("成交單價"), "600");
    await setUnit("股");
    await user.type(field("成交股數"), "1000");
    expect(field("費用與稅")).toHaveValue("855");
    await user.clear(field("費用與稅"));
    await user.type(field("費用與稅"), "500");
  }

  test("[REC-R3.5] keeps a changed fee when the shares change", async () => {
    await fillManualFee();
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "2000");
    expect(field("費用與稅")).toHaveValue("500");
  });

  test("[REC-R3.6] goes back to the estimate", async () => {
    await fillManualFee();
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "2000");
    await user.click(screen.getByRole("button", { name: "改回試算" }));
    expect(field("費用與稅")).toHaveValue("1,710");
    expect(
      within(feeStep()).queryByRole("button", { name: "改回試算" }),
    ).not.toBeInTheDocument();
  });

  test("keeps 改回試算 next to the fee error", async () => {
    await fillManualFee();
    await user.clear(field("費用與稅"));
    await submit("新增買進紀錄");
    expect(screen.getAllByText("請填寫費用與稅").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "改回試算" }));
    expect(field("費用與稅")).toHaveValue("855");
  });

  test("keeps the first four decimals of a pasted price", async () => {
    renderTradeEditor();
    await user.click(field("成交單價"));
    await user.paste("1041.66667");
    expect(field("成交單價")).toHaveValue("1,041.6666");
  });

  test("[REC-R3.7] keeps estimating a record whose fee is the estimate", async () => {
    quotes["2330"] = typeQuote("2330", "stock");
    const record = { ...trade("2330", "2024-03-01", 1000, 600), handling_fee: 855 };
    renderTradeEditor({ record, trades: [record] });
    await act(async () => {});
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "610");
    expect(field("費用與稅")).toHaveValue("869");
  });

  async function fillEstimatedFee(): Promise<void> {
    renderTradeEditor();
    await user.type(field("成交單價"), "600");
    await setUnit("股");
    await user.type(field("成交股數"), "1000");
    expect(field("費用與稅")).toHaveValue("855");
  }

  test("[REC-R3.8] clears the estimate with the price", async () => {
    await fillEstimatedFee();
    await user.clear(field("成交單價"));
    expect(field("費用與稅")).toHaveValue("");
  });

  test("[REC-R3.9] counts a cleared fee as changed", async () => {
    await fillEstimatedFee();
    await user.clear(field("費用與稅"));
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "2000");
    expect(field("費用與稅")).toHaveValue("");
    expect(feeHintText()).toContain("試算是 1,710 元");
    expect(within(feeStep()).getByRole("button", { name: "改回試算" })).toBeVisible();
  });

  test("[REC-R3.10] charges nothing for stock dividends", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交單價"), "0");
    await setUnit("股");
    await user.type(field("成交股數"), "50");
    expect(field("費用與稅")).toHaveValue("0");
    expect(getByCombinedText("應付金額0元", summary())).toBeInTheDocument();
  });

  test("[REC-R3.11] keeps a changed fee when the side changes", async () => {
    await fillManualFee();
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    expect(field("費用與稅")).toHaveValue("500");
  });

  async function fillSell({
    sid,
    date,
    price,
    shares,
    trades = [],
  }: {
    sid: string;
    date?: string;
    price: string;
    shares: string;
    trades?: TradeRecord[];
  }): Promise<void> {
    renderTradeEditor({ trades });
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await searchAndSelect(sid);
    if (date) fireEvent.change(dateInput("交易日期"), { target: { value: date } });
    await user.type(field("成交單價"), price);
    await setUnit("股");
    await user.type(field("成交股數"), shares);
  }

  test("[REC-R3.12] floors the handling fee and the tax apart", async () => {
    vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
    quotes["2317"] = typeQuote("2317", "stock");
    await fillSell({ sid: "2317", date: "2026-11-25", price: "26", shares: "100" });
    expect(field("費用與稅")).toHaveValue("10");
    expect(feeHintText()).toContain("用一般稅率試算：手續費 3 元＋證交稅 7 元");
    expect(
      within(feeStep()).getByRole("button", { name: "改用當沖稅率" }),
    ).toBeVisible();
    expect(
      within(feeStep()).queryByRole("button", { name: "改用一般稅率" }),
    ).not.toBeInTheDocument();
  });

  test("[REC-R3.13] sells an ETF", async () => {
    vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
    quotes["0050"] = typeQuote("0050", "etf");
    await fillSell({
      sid: "0050",
      date: "2026-11-25",
      price: "200",
      shares: "1000",
      trades: [trade("0050", "2026-11-25", 1000)],
    });
    expect(field("費用與稅")).toHaveValue("485");
    for (const name of ["改用一般稅率", "改用當沖稅率", "改回試算"]) {
      expect(within(feeStep()).queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  test("[REC-R3.14] sells a bond ETF", async () => {
    quotes["00679B"] = typeQuote("00679B", "bond_etf");
    await fillSell({ sid: "00679B", price: "28.6", shares: "10000" });
    expect(field("費用與稅")).toHaveValue("407");
  });

  async function fillDayTradeSell(): Promise<void> {
    vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
    quotes["2330"] = typeQuote("2330", "stock");
    await fillSell({
      sid: "2330",
      date: "2026-11-25",
      price: "1040",
      shares: "1000",
      trades: [trade("2330", "2026-11-25", 1000)],
    });
  }

  test("[REC-R3.15] defaults to the day-trade rate after a same-day buy", async () => {
    await fillDayTradeSell();
    expect(field("費用與稅")).toHaveValue("3,042");
    expect(feeHintText()).toContain("用當沖稅率試算");
  });

  test("[REC-R3.16] keeps the normal rate once chosen", async () => {
    await fillDayTradeSell();
    await user.click(screen.getByRole("button", { name: "改用一般稅率" }));
    expect(field("費用與稅")).toHaveValue("4,602");
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-24" } });
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-25" } });
    expect(feeHintText()).toContain("用一般稅率試算");
    expect(field("費用與稅")).toHaveValue("4,602");
  });

  test("[REC-R3.17] edits a record estimated with the day-trade rate", async () => {
    quotes["2330"] = typeQuote("2330", "stock");
    const record = { ...trade("2330", "2026-11-24", -1000, 1040), handling_fee: 3042 };
    renderTradeEditor({ record, trades: [record] });
    await act(async () => {});
    expect(feeHintText()).toContain("用當沖稅率試算");
    expect(
      within(feeStep()).getByRole("button", { name: "改用一般稅率" }),
    ).toBeVisible();
    expect(
      within(feeStep()).queryByRole("button", { name: "改用當沖稅率" }),
    ).not.toBeInTheDocument();
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "1050");
    expect(field("費用與稅")).toHaveValue("3,071");
  });

  test("[REC-R3.18] ignores a same-day stock dividend", async () => {
    vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
    quotes["2330"] = typeQuote("2330", "stock");
    await fillSell({
      sid: "2330",
      date: "2026-11-25",
      price: "1040",
      shares: "1000",
      trades: [trade("2330", "2026-11-25", 50, 0)],
    });
    expect(feeHintText()).toContain("用一般稅率試算");
    expect(field("費用與稅")).toHaveValue("4,602");
  });

  /** REC-R3.24 and REC-R3.25: REC-R3.15's sell, with the records not yet in. */
  async function fillDayTradeSellBeforeRecords(options: RenderOptions) {
    vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
    quotes["2330"] = typeQuote("2330", "stock");
    const { store } = renderTradeEditor({
      trades: [trade("2330", "2026-11-25", 1000)],
      ...options,
    });
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await searchAndSelect("2330");
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-25" } });
    await user.type(field("成交單價"), "1040");
    await setUnit("張");
    await user.type(field("成交股數"), "1");
    return store;
  }

  test("[REC-R3.24] defaults to the normal rate when the records fail to load", async () => {
    await fillDayTradeSellBeforeRecords({ hasLoaded: false, didTradesLoadFail: true });
    expect(field("費用與稅")).toHaveValue("4,602");
    expect(feeHintText()).toContain("用一般稅率試算");
  });

  test("[REC-R3.25] switches to the day-trade rate once the records load", async () => {
    const store = await fillDayTradeSellBeforeRecords({ hasLoaded: false });
    expect(field("費用與稅")).toHaveValue("4,602");
    expect(feeHintText()).toContain("用一般稅率試算");

    act(() => {
      store.dispatch({ type: "tradeRecord/finishLoading" });
    });
    expect(field("費用與稅")).toHaveValue("3,042");
    expect(feeHintText()).toContain("用當沖稅率試算");
  });

  test("[REC-R3.19] takes a stock as unclassified without its type", async () => {
    await fillSell({ sid: "0050", price: "200", shares: "1000" });
    expect(field("費用與稅")).toHaveValue("885");
  });

  test("[REC-R3.20] estimates again once the type arrives", async () => {
    quotes["0050"] = typeQuote("0050", "etf");
    quoteDelays["0050"] = 3000;
    await fillSell({ sid: "0050", price: "200", shares: "1000" });
    expect(field("費用與稅")).toHaveValue("885");
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(field("費用與稅")).toHaveValue("485");
  });

  const etfSell = (): TradeRecord => ({
    ...trade("0050", "2026-11-20", -1000, 200),
    handling_fee: 485,
  });

  test("[REC-R3.21] compares the saved fee once the type arrives", async () => {
    quotes["0050"] = typeQuote("0050", "etf");
    quoteDelays["0050"] = 3000;
    const record = etfSell();
    renderTradeEditor({ record, trades: [record] });
    expect(field("費用與稅")).toHaveValue("485");
    expect(feeHintText()).not.toContain("試算");
    expect(within(feeStep()).queryByRole("button")).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "210");
    expect(field("費用與稅")).toHaveValue("509");
  });

  test("[REC-R3.22] goes back to a rate after a change", async () => {
    await fillDayTradeSell();
    await user.clear(field("費用與稅"));
    await user.type(field("費用與稅"), "2650");
    expect(feeHintText()).toContain("試算：一般稅率 4,602 元，當沖稅率 3,042 元。");
    expect(
      within(feeStep()).getByRole("button", { name: "改用一般稅率" }),
    ).toBeVisible();
    expect(
      within(feeStep()).getByRole("button", { name: "改用當沖稅率" }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "改用一般稅率" }));
    expect(field("費用與稅")).toHaveValue("4,602");
  });

  test("[REC-R3.23] keeps a fee changed before the comparison", async () => {
    quotes["0050"] = typeQuote("0050", "etf");
    quoteDelays["0050"] = 3000;
    const record = etfSell();
    renderTradeEditor({ record, trades: [record] });
    await user.clear(field("費用與稅"));
    await user.type(field("費用與稅"), "480");
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(field("費用與稅")).toHaveValue("480");
  });

  test("tells the ETF rate in the hint", async () => {
    quotes["0050"] = typeQuote("0050", "etf");
    await fillSell({ sid: "0050", price: "200", shares: "1000" });
    expect(feeHintText()).toContain(
      "手續費 285 元＋證交稅 200 元，ETF 的證交稅率是 0.1%",
    );
  });

  test("tells the tax-free type in the hint", async () => {
    quotes["00679B"] = typeQuote("00679B", "bond_etf");
    await fillSell({ sid: "00679B", price: "28.6", shares: "10000" });
    expect(feeHintText()).toContain("手續費 407 元＋證交稅 0 元，債券 ETF 免證交稅");
  });

  test("tells the day-trade rate in the collapsed summary", async () => {
    vi.setSystemTime(new Date(2026, 10, 25, 10, 0));
    quotes["2330"] = typeQuote("2330", "stock");
    renderTradeEditor({ trades: [trade("2330", "2026-11-25", 1000)], isNarrow: true });
    await searchAndSelect("2330");
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await setUnit("股");
    await user.type(field("成交股數"), "1000");
    await user.type(field("成交單價"), "1040");
    await user.click(within(step("交易日期")).getByRole("button", { expanded: false }));
    expect(stepSummary("費用與稅")).toContain("3,042 元試算・當沖");
  });
});

describe("editing, leaving and adding another", () => {
  test("[REC-R8.1] edits a sell record", async () => {
    const buy = trade("2317", "2024-04-01", 200, 140);
    const sell = trade("2317", "2024-05-02", -200, 150);
    const { hideModal } = renderTradeEditor({ record: sell, trades: [buy, sell] });
    expect(screen.getByRole("heading", { name: "編輯交易紀錄" })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: "賣出", selected: true }),
    ).toBeInTheDocument();
    expect(field("成交股數")).toHaveValue("200");
    expect(screen.getByRole("tab", { name: "股", selected: true })).toBeInTheDocument();
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "100");
    await submit("儲存變更");
    await waitFor(() => expect(hideModal).toHaveBeenCalled());
    expect(mockSaveTradeRecord.mock.calls[0][1]).toMatchObject({
      id: sell.id,
      deal_quantity: -100,
    });
  });

  async function addSellRecord(isNarrow = false) {
    const utils = renderTradeEditor({ isNarrow });
    await searchAndSelect("2330");
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-20" } });
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await submit("新增賣出紀錄");
    await screen.findByText("已新增賣出紀錄");
    return utils;
  }

  test("[REC-R12.3] keeps the side, unit and date for another record", async () => {
    await addSellRecord();
    await user.click(screen.getByRole("button", { name: "再記一筆" }));
    expect(screen.getByRole("heading", { name: "新增交易紀錄" })).toBeInTheDocument();
    expect(stockInput()).toHaveValue("");
    expect(field("成交股數")).toHaveValue("");
    expect(field("成交單價")).toHaveValue("");
    expect(
      screen.getByRole("tab", { name: "賣出", selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "張", selected: true })).toBeInTheDocument();
    expect(dateInput("交易日期")).toHaveValue("2026-11-20");
  });

  test("[REC-R12.5] shows the amount and holdings after saving", async () => {
    const holding = trade("2330", "2026-11-20", 2000, 1000);
    renderTradeEditor({ trades: [holding] });
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    await user.type(field("成交單價"), "1040");
    await submit("新增買進紀錄");
    await screen.findByRole("heading", { name: /已新增/ });
    expect(screen.getByText("已新增買進紀錄")).toBeInTheDocument();
    expect(screen.getByText("2330 台積電・11/24（二）")).toBeInTheDocument();
    expect(screen.getByText("3,124,446 元")).toBeInTheDocument();
    expect(screen.getByText("2 張 → 5 張")).toBeInTheDocument();
  });

  test("[REC-R13.4] asks before closing a changed window", async () => {
    const { hideModal } = renderTradeEditor();
    await user.type(field("成交單價"), "600");
    fireEvent.keyDown(field("成交單價"), { key: "Escape" });
    expect(screen.getByText("捨棄變更？")).toBeInTheDocument();
    expect(hideModal).not.toHaveBeenCalled();
  });

  test("[REC-R13.5] leaves another blank record without asking", async () => {
    const { hideModal } = await addSellRecord(true);
    await user.click(screen.getByRole("button", { name: "再記一筆" }));
    await user.click(screen.getByRole("button", { name: "返回" }));
    expect(screen.queryByText("捨棄變更？")).not.toBeInTheDocument();
    expect(hideModal).toHaveBeenCalled();
  });

  test("[REC-R13.6] closes only the search results on Escape", async () => {
    const { hideModal } = renderTradeEditor();
    await user.type(stockInput(), "23");
    advance(300);
    await screen.findAllByRole("option");
    fireEvent.keyDown(stockInput(), { key: "Escape" });
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(screen.queryByText("捨棄變更？")).not.toBeInTheDocument();
    expect(hideModal).not.toHaveBeenCalled();
  });

  test("closes only the failed search on Escape from 「重試」", async () => {
    const { hideModal } = renderTradeEditor();
    await failStockSearch();
    await user.tab();
    advance(150);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();
    expect(
      screen.queryByText("目前無法搜尋股票，請稍後再試。"),
    ).not.toBeInTheDocument();
    expect(stockInput()).toHaveFocus();
    expect(hideModal).not.toHaveBeenCalled();
  });

  test("[REC-R13.11] keeps the search text on Escape in the edit page", async () => {
    renderTradeEditor({ presentation: "page" });
    await user.type(stockInput(), "23");
    advance(300);
    await screen.findByRole("option", { name: /2330/ });

    // jsdom does not clear a search input on Escape the way Chrome does, so this
    // checks that the browser is told not to.
    const isDefaultAllowed = fireEvent.keyDown(stockInput(), { key: "Escape" });
    expect(isDefaultAllowed).toBe(false);
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(stockInput()).toHaveValue("23");
  });

  test("keeps editing when the user goes Back from 捨棄變更？", async () => {
    const { hideModal } = renderTradeEditor({ isNarrow: true });
    await user.type(field("成交單價"), "600");
    await user.click(screen.getByRole("button", { name: "返回" }));
    expect(screen.getByText("捨棄變更？")).toBeInTheDocument();

    await pressBack();

    await waitFor(() =>
      expect(screen.queryByText("捨棄變更？")).not.toBeInTheDocument(),
    );
    expect(getCurrentPath()).toBe("/");
    expect(field("成交單價")).toHaveValue("600");
    expect(hideModal).not.toHaveBeenCalled();
  });

  test("[REC-R13.7] leaves with only search text without asking", async () => {
    const { hideModal } = renderTradeEditor({ isNarrow: true });
    await user.type(stockInput(), "23");
    await user.click(screen.getByRole("button", { name: "返回" }));
    expect(screen.queryByText("捨棄變更？")).not.toBeInTheDocument();
    expect(hideModal).toHaveBeenCalled();
  });
});

describe("steps", () => {
  const summaryOf = (title: string): string =>
    within(step(title)).getByRole("button", { expanded: false }).textContent ?? "";

  test("[REC-R21.1] opens the first step of a new trade record", () => {
    renderTradeEditor({ isNarrow: true });
    expect(within(step("股票")).getByRole("combobox")).toBeVisible();
    expect(summaryOf("交易日期")).toContain("11/24（二）");
    expect(summaryOf("成交")).toContain("還沒填");
    expect(summaryOf("成交")).not.toContain("買進");
    expect(summaryOf("費用與稅")).toContain("填好股數與單價後自動試算");
  });

  test("[REC-R21.2] opens the next step once a stock is picked", async () => {
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    expect(summaryOf("股票")).toContain("2330 台積電");
    expect(summaryOf("股票")).not.toContain("買進");
    expect(field("成交股數")).toBeVisible();
    expect(field("成交股數")).toHaveFocus();
  });

  test("[REC-R21.3] collapses every step when editing", () => {
    const buy = trade("2317", "2024-04-01", 200, 140);
    const record = { ...trade("2317", "2024-05-02", -200, 150), handling_fee: 132 };
    renderTradeEditor({ isNarrow: true, record, trades: [buy, record] });
    expect(summaryOf("股票")).toContain("2317 鴻海");
    expect(summaryOf("交易日期")).toContain("2024/5/2（四）");
    expect(summaryOf("成交")).toContain("賣出・200 股 × 150 元");
    expect(summaryOf("費用與稅")).toContain("132 元");
  });

  test("[REC-R21.6] focuses the primary button when every step is filled", async () => {
    const record = trade("2330", "2024-03-01", 1000, 600);
    renderTradeEditor({ isNarrow: true, record, trades: [record] });
    await user.click(within(step("股票")).getByRole("button"));
    await user.click(screen.getByRole("button", { name: /更換$/ }));
    await user.type(stockInput(), "2317");
    advance(300);
    await user.click(await screen.findByRole("option", { name: /2317/ }));
    expect(summaryOf("股票")).toContain("2317 鴻海");
    expect(screen.getByRole("button", { name: "儲存變更" })).toHaveFocus();
  });

  test("[REC-R21.8] skips a stock chosen in advance", async () => {
    renderTradeEditor({ isNarrow: true, defaultSid: "2330" });
    await waitFor(() => expect(summaryOf("股票")).toContain("2330 台積電"));
    const quantityStep = step("成交");
    expect(field("成交股數")).toBeVisible();
    expect(within(quantityStep).getByRole("tablist", { name: "買賣別" })).toBeVisible();
    await user.click(within(quantityStep).getByRole("tab", { name: "賣出" }));
    expect(screen.getByRole("button", { name: "新增賣出紀錄" })).toBeInTheDocument();
  });

  test("marks a partly filled step", async () => {
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    await user.click(within(step("交易日期")).getByRole("button"));
    expect(summaryOf("成交")).toContain("還沒填完");
  });

  test("[REC-R21.9] flags a future date in the collapsed step", async () => {
    renderTradeEditor({ isNarrow: true });
    await user.click(within(step("交易日期")).getByRole("button"));
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-25" } });
    await user.click(within(step("成交")).getByRole("button"));
    expect(summaryOf("交易日期")).toContain("交易日期不能晚於今天");
  });

  test("[REC-R21.10] flags search text left in the collapsed step", async () => {
    const record = trade("2317", "2024-05-02", -200, 150);
    renderTradeEditor({ isNarrow: true, record, trades: [record] });
    await user.click(within(step("股票")).getByRole("button"));
    await user.click(screen.getByRole("button", { name: /更換$/ }));
    await user.type(stockInput(), "2330");
    await user.click(within(step("成交")).getByRole("button"));
    advance(150);
    expect(summaryOf("股票")).toContain("2317 鴻海");
    expect(summaryOf("股票")).toContain("請從搜尋結果選擇一檔股票");
  });

  test("scrolls the focused field into view when the keyboard opens", async () => {
    // Once the keyboard opens, the edit page is fixed to the area the keyboard leaves
    // visible, which undoes the browser's own scroll to the focused field, so the
    // field would stay under the summary.
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(714);
    const keyboard = Object.assign(new EventTarget(), {
      height: 714,
      offsetTop: 0,
      scale: 1,
    });
    vi.stubGlobal("visualViewport", keyboard);
    const scrollIntoView = Element.prototype.scrollIntoView as Mock;
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    await user.click(field("成交股數"));
    scrollIntoView.mockClear();

    act(() => {
      keyboard.height = 404;
      keyboard.dispatchEvent(new Event("resize"));
    });

    expect(scrollIntoView.mock.contexts).toEqual([field("成交股數")]);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  });

  test("leaves the scroll alone while the page pans above the keyboard", async () => {
    // The visible area moves on every frame while the user pans the page, and
    // scrolling the focused field back each time would fight the user.
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(714);
    const keyboard = Object.assign(new EventTarget(), {
      height: 404,
      offsetTop: 0,
      scale: 1,
    });
    vi.stubGlobal("visualViewport", keyboard);
    const scrollIntoView = Element.prototype.scrollIntoView as Mock;
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    await user.click(field("成交股數"));
    scrollIntoView.mockClear();

    act(() => {
      keyboard.offsetTop = 100;
      keyboard.dispatchEvent(new Event("scroll"));
    });

    // The compact summary drops the missing fields, so the page is above the keyboard.
    expect(within(summary()).queryByText("還沒填：股數與單價")).not.toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});

describe("stock suggestions", () => {
  test("[REC-R22.7] selects nothing on Enter in an empty field", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", 1000)] });
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await user.click(stockInput());
    expect(screen.getByText("最近記過")).toBeInTheDocument();
    await user.type(stockInput(), "{Enter}");
    expect(stockInput()).toHaveValue("");
    expect(screen.queryByRole("button", { name: /更換$/ })).not.toBeInTheDocument();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });

  const optionSids = (): string[] =>
    screen
      .getAllByRole("option")
      .map((option) => within(option).getByText(/^\d{4}\w*$/).textContent ?? "");

  test("[REC-R22.1] lists recently recorded stocks for a buy", async () => {
    renderTradeEditor({
      trades: [
        trade("00878", "2026-11-20", 1000),
        trade("2330", "2026-10-01", 1000),
        trade("0050", "2026-11-22", 1000),
        trade("2330", "2026-09-15", 1000),
      ],
    });
    await user.click(stockInput());
    expect(screen.getByText("最近記過")).toBeInTheDocument();
    expect(optionSids()).toEqual(["2330", "0050", "00878"]);
  });

  test("[REC-R22.2] lists at most five stocks", async () => {
    renderTradeEditor({
      trades: ["2330", "0050", "00878", "2317", "2454", "2412"].map((sid) =>
        trade(sid, "2026-11-01", 1000),
      ),
    });
    await user.click(stockInput());
    expect(optionSids()).toEqual(["2412", "2454", "2317", "00878", "0050"]);
  });

  test("[REC-R22.3] lists recently recorded stocks for a sell too", async () => {
    renderTradeEditor({
      trades: ["2881", "2330", "0050", "00878", "2317", "2454"].map((sid) =>
        trade(sid, "2026-11-01", 1000),
      ),
    });
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await user.click(stockInput());
    expect(screen.getByText("最近記過")).toBeInTheDocument();
    expect(screen.queryByText("持股")).not.toBeInTheDocument();
    expect(optionSids()).toEqual(["2454", "2317", "00878", "0050", "2330"]);
  });

  test("shows no list without records", async () => {
    renderTradeEditor();
    await user.click(stockInput());
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  test("chooses a suggestion only with the arrow keys", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", 1000)] });
    await user.click(stockInput());
    await user.type(stockInput(), "{Enter}");
    expect(stockInput()).toBeInTheDocument();
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
    await user.type(stockInput(), "{ArrowDown}{Enter}");
    expect(screen.getByRole("button", { name: "台積電2330更換" })).toBeInTheDocument();
  });

  test("lists the suggestions from the top when the search text is cleared", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", 1000)] });
    await user.type(stockInput(), "23");
    advance(300);
    await screen.findAllByRole("option");
    screen.getByRole("listbox").scrollTop = 60;
    await user.clear(stockInput());
    expect(screen.getByRole("listbox", { name: "最近記過" }).scrollTop).toBe(0);
  });

  test("lists the suggestions again after Escape", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", 1000)] });
    await user.click(stockInput());
    fireEvent.keyDown(stockInput(), { key: "Escape" });
    expect(screen.queryByText("最近記過")).not.toBeInTheDocument();
    await user.click(field("成交單價"));
    advance(150);
    await user.click(stockInput());
    expect(screen.getByText("最近記過")).toBeInTheDocument();
  });
});

describe("amount and holdings", () => {
  test("[REC-R23.1] shows the payable amount of a buy", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", 2000)] });
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    await user.type(field("成交單價"), "1040");
    expect(getByCombinedText("成交金額3,120,000 元", summary())).toBeInTheDocument();
    expect(getByCombinedText("費用與稅4,446 元", summary())).toBeInTheDocument();
    expect(getByCombinedText("應付金額3,124,446元", summary())).toBeInTheDocument();
    expect(getByCombinedText("庫存2張→5張", summary())).toBeInTheDocument();
  });

  test("[REC-R23.2] shows the receivable amount of a sell", async () => {
    quotes["00878"] = typeQuote("00878", "etf");
    renderTradeEditor({ trades: [trade("00878", "2026-11-01", 5000)] });
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await searchAndSelect("00878");
    await user.type(field("成交股數"), "5");
    await user.type(field("成交單價"), "22.35");
    expect(getByCombinedText("成交金額111,750 元", summary())).toBeInTheDocument();
    expect(getByCombinedText("費用與稅270 元", summary())).toBeInTheDocument();
    expect(getByCombinedText("應收金額111,480元", summary())).toBeInTheDocument();
    expect(getByCombinedText("庫存5張→0股", summary())).toBeInTheDocument();
  });

  test("[REC-R23.3] leaves out the edited record from the holdings after", async () => {
    const buy = trade("2317", "2024-04-01", 1700);
    const sell = trade("2317", "2024-05-02", -200);
    renderTradeEditor({ record: sell, trades: [buy, sell] });
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "100");
    expect(getByCombinedText("庫存1.5張→1.6張", summary())).toBeInTheDocument();
  });

  test("[REC-R23.4] waits for the price", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    expect(
      getByCombinedText("應付金額填好股數與單價後計算", summary()),
    ).toBeInTheDocument();
  });

  test("[REC-R23.5] shows a shortfall", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", 2000)] });
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    expect(getByCombinedText("庫存2張→不足 1張", summary())).toBeInTheDocument();
  });

  test("[REC-R23.8] waits for the fee", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1");
    await user.type(field("成交單價"), "600");
    await user.clear(field("費用與稅"));
    expect(
      getByCombinedText("應付金額填好費用與稅後計算", summary()),
    ).toBeInTheDocument();
  });

  test("[REC-R23.10] rounds the trade amount", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    await setUnit("股");
    await user.type(field("成交股數"), "333");
    await user.type(field("成交單價"), "10.55");
    expect(getByCombinedText("成交金額3,513 元", summary())).toBeInTheDocument();
    expect(getByCombinedText("費用與稅5 元", summary())).toBeInTheDocument();
    expect(getByCombinedText("應付金額3,518元", summary())).toBeInTheDocument();
  });

  test("[REC-R23.11] starts from a shortfall", async () => {
    renderTradeEditor({ trades: [trade("2330", "2026-11-01", -1000)] });
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "3");
    expect(getByCombinedText("庫存不足 1張→2張", summary())).toBeInTheDocument();
  });
});

describe("oversold sells", () => {
  const warningFor = (date: string, shares: string): string =>
    `存下這筆之後，${date}的賣出會比當時的庫存多 ${shares} 股。如果有更早的買進還沒記，可以先補記。`;

  async function addTrade(
    trades: TradeRecord[],
    { side, date, lots }: { side: "買進" | "賣出"; date?: string; lots?: string },
  ): Promise<void> {
    renderTradeEditor({ trades });
    if (side === "賣出") await user.click(screen.getByRole("tab", { name: "賣出" }));
    await searchAndSelect("2330");
    if (date) {
      fireEvent.change(dateInput("交易日期"), { target: { value: date } });
    }
    if (lots) await user.type(field("成交股數"), lots);
  }

  test("[REC-R24.1] warns about selling more than the holdings", async () => {
    await addTrade([trade("2330", "2026-11-20", 2000)], { side: "賣出", lots: "3" });
    await user.type(field("成交單價"), "1050");
    expect(field("成交股數")).toHaveAccessibleDescription(
      expect.stringContaining(warningFor("11/24（二）", "1,000")),
    );
    expect(within(summary()).queryByText(/存下這筆之後/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "新增賣出紀錄" }));
    await screen.findByText("已新增賣出紀錄");
    expect(mockSaveTradeRecord).toHaveBeenCalledTimes(1);
  });

  test("flags the collapsed step", async () => {
    // The notice under the quantity is out of sight once its step collapses, and a
    // backfilled sell can leave the holdings line looking fine.
    renderTradeEditor({ trades: [trade("2330", "2026-11-20", 2000)], isNarrow: true });
    await searchAndSelect("2330");
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await user.type(field("成交股數"), "3");
    await user.type(field("成交單價"), "1050");
    await user.click(within(step("費用與稅")).getByRole("button"));
    expect(
      within(step("成交")).getByText("會有一筆賣出超過當時的庫存"),
    ).toBeInTheDocument();
  });

  test("[REC-R24.13] flags both problems on the collapsed step", async () => {
    quotes = {
      "2330": makeStockInfo({
        sid: "2330",
        name: "台積電",
        close: 1045,
        fluct_price: 15,
      }),
    };
    renderTradeEditor({
      trades: [trade("2330", "2026-11-20", 2000)],
      isNarrow: true,
      stockInfo: quotes,
    });
    await searchAndSelect("2330");
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await user.type(field("成交股數"), "3");
    await user.type(field("成交單價"), "10400");
    await user.click(within(step("費用與稅")).getByRole("button"));
    const collapsed = within(step("成交"));
    expect(collapsed.getByText(/單價超出今天的漲跌停範圍/)).toBeInTheDocument();
    expect(collapsed.getByText(/會有一筆賣出超過當時的庫存/)).toBeInTheDocument();
  });

  test("[REC-R24.14] flags only the missing price on the collapsed step", async () => {
    // The missing price is what blocks the save; the shortfall shows again once the
    // price is filled.
    renderTradeEditor({ trades: [trade("2330", "2026-11-20", 2000)], isNarrow: true });
    await searchAndSelect("2330");
    await user.click(screen.getByRole("tab", { name: "賣出" }));
    await user.type(field("成交股數"), "3");
    await submit("新增賣出紀錄");
    await user.click(within(step("費用與稅")).getByRole("button"));
    const collapsed = within(within(step("成交")).getByRole("button"));
    expect(collapsed.getByText("請填寫成交單價")).toBeInTheDocument();
    expect(collapsed.queryByText(/會有一筆賣出超過當時的庫存/)).not.toBeInTheDocument();
  });

  test("[REC-R24.2] does not warn when selling every share", async () => {
    await addTrade([trade("2330", "2026-11-20", 2000)], { side: "賣出", lots: "2" });
    expect(screen.queryByText(/存下這筆之後/)).not.toBeInTheDocument();
  });

  test("[REC-R24.3] warns about a sell earlier than the buy", async () => {
    await addTrade([trade("2330", "2026-11-20", 2000)], {
      side: "賣出",
      date: "2026-11-10",
      lots: "1",
    });
    expect(getByCombinedText("庫存2張→1張", summary())).toBeInTheDocument();
    expect(screen.getByText(warningFor("11/10（二）", "1,000"))).toBeInTheDocument();
  });

  test("[REC-R24.4] warns when an edited sell grows", async () => {
    const buy = trade("2317", "2024-04-01", 1700);
    const sell = trade("2317", "2024-05-02", -200);
    renderTradeEditor({ record: sell, trades: [buy, sell] });
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "1800");
    expect(screen.getByText(warningFor("2024/5/2（四）", "100"))).toBeInTheDocument();
  });

  test("[REC-R24.5] warns about a later sell", async () => {
    await addTrade(
      [trade("2330", "2026-11-02", 2000), trade("2330", "2026-11-20", -2000)],
      { side: "賣出", date: "2026-11-10", lots: "1" },
    );
    expect(screen.getByText(warningFor("11/20（五）", "1,000"))).toBeInTheDocument();
  });

  test("[REC-R24.6] warns when an edited buy shrinks", async () => {
    const buy = trade("2330", "2026-11-02", 2000);
    const sell = trade("2330", "2026-11-20", -2000);
    renderTradeEditor({ record: buy, trades: [buy, sell] });
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "1");
    expect(screen.getByText(warningFor("11/20（五）", "1,000"))).toBeInTheDocument();
  });

  test("[REC-R24.7] waits for the shares", async () => {
    await addTrade([trade("2330", "2026-11-20", -2000)], {
      side: "買進",
      date: "2026-11-10",
    });
    expect(screen.queryByText(/存下這筆之後/)).not.toBeInTheDocument();
  });

  test("[REC-R24.8] does not warn about an earlier shortfall", async () => {
    await addTrade([trade("2330", "2026-11-01", -2000)], {
      side: "買進",
      date: "2026-11-10",
      lots: "1",
    });
    expect(screen.queryByText(/存下這筆之後/)).not.toBeInTheDocument();
  });

  test("[REC-R24.9] warns when an edited buy moves later", () => {
    const buy = trade("2330", "2026-11-02", 2000);
    const sell = trade("2330", "2026-11-20", -2000);
    renderTradeEditor({ record: buy, trades: [buy, sell] });
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-23" } });
    expect(screen.getByText(warningFor("11/20（五）", "2,000"))).toBeInTheDocument();
  });

  test("[REC-R24.10] puts a new record last on its day", async () => {
    await addTrade([trade("2330", "2026-11-20", 1000)], {
      side: "賣出",
      date: "2026-11-20",
      lots: "1",
    });
    expect(screen.queryByText(/存下這筆之後/)).not.toBeInTheDocument();
    expect(getByCombinedText("庫存1張→0股", summary())).toBeInTheDocument();
  });

  test("[REC-R24.11] does not warn about an unchanged shortfall", async () => {
    const sell = trade("2330", "2026-11-20", -1000);
    renderTradeEditor({ record: sell, trades: [sell] });
    await user.clear(field("成交單價"));
    await user.type(field("成交單價"), "1050");
    expect(screen.queryByText(/存下這筆之後/)).not.toBeInTheDocument();
  });
});

describe("price limit", () => {
  const quote = (
    close: number,
    previousClose: number,
  ): { [sid: string]: StockInfo } => ({
    "2330": makeStockInfo({
      sid: "2330",
      name: "台積電",
      close,
      fluct_price: close - previousClose,
    }),
    "00878": makeStockInfo({
      sid: "00878",
      name: "國泰永續高股息",
      close,
      fluct_price: close - previousClose,
      security_type: "etf",
    }),
  });

  async function typePrice(
    price: string,
    {
      stockInfo,
      sid = "2330",
      date,
    }: { stockInfo?: { [sid: string]: StockInfo }; sid?: string; date?: string },
  ): Promise<void> {
    quotes = stockInfo ?? {};
    renderTradeEditor({ stockInfo, isNarrow: false });
    await searchAndSelect(sid);
    if (date) fireEvent.change(dateInput("交易日期"), { target: { value: date } });
    await user.type(field("成交單價"), price);
  }

  const limitWarning =
    "2330 今天的成交價應在 927 到 1,133 元之間，請確認單價有沒有打錯。";

  test("[REC-R25.1] warns about a price outside the limit", async () => {
    await typePrice("10400", { stockInfo: quote(1045, 1030) });
    expect(screen.getByText(limitWarning)).toBeInTheDocument();
  });

  test("[REC-R25.2] accepts the upper limit", async () => {
    await typePrice("1133", { stockInfo: quote(1045, 1030) });
    expect(screen.queryByText(limitWarning)).not.toBeInTheDocument();
  });

  test("[REC-R25.3] checks only today's trades", async () => {
    await typePrice("10400", { stockInfo: quote(1045, 1030), date: "2026-11-23" });
    expect(screen.queryByText(/今天的成交價應在/)).not.toBeInTheDocument();
  });

  test("[REC-R25.4] skips a stock without a price", async () => {
    await typePrice("10400", { stockInfo: quote(0, 0) });
    expect(screen.queryByText(/今天的成交價應在/)).not.toBeInTheDocument();
  });

  test("accepts the lower limit", async () => {
    await typePrice("927", { stockInfo: quote(1045, 1030) });
    expect(screen.queryByText(/今天的成交價應在/)).not.toBeInTheDocument();
  });

  test("[REC-R25.6] flags the collapsed step", async () => {
    quotes = quote(1045, 1030);
    renderTradeEditor({ isNarrow: true, stockInfo: quotes });
    await searchAndSelect("2330");
    await user.type(field("成交單價"), "10400");
    await user.click(within(step("費用與稅")).getByRole("button"));
    expect(
      within(step("成交")).getByText("單價超出今天的漲跌停範圍"),
    ).toBeInTheDocument();
  });

  test("[REC-R25.7] skips a stock whose price is not loaded", async () => {
    renderTradeEditor({
      trades: [trade("2330", "2026-10-01", 1000), trade("2330", "2026-11-02", -1000)],
      isNarrow: true,
    });
    sendRequest.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    await user.click(stockInput());
    await user.click(screen.getByRole("option", { name: /2330/ }));
    await user.type(field("成交單價"), "10400");

    expect(stepSummary("股票")).toContain("2330 台積電");
    expect(screen.queryByText(/今天的成交價應在/)).not.toBeInTheDocument();
  });

  test("[REC-R25.8] skips a zero price", async () => {
    await typePrice("0", { stockInfo: quote(1045, 1030) });
    expect(screen.queryByText(/今天的成交價應在/)).not.toBeInTheDocument();
  });

  test("[REC-R25.9] rounds the range to cents", async () => {
    await typePrice("24.73", { stockInfo: quote(22.5, 22.47), sid: "00878" });
    expect(
      screen.getByText(
        "00878 今天的成交價應在 20.22 到 24.72 元之間，請確認單價有沒有打錯。",
      ),
    ).toBeInTheDocument();
  });

  test("[REC-R25.10] skips a delisted stock", async () => {
    // Without the mark, 9 would be outside 11.8's range of 10.62 to 12.98.
    await typePrice("9", {
      stockInfo: {
        "2888": makeStockInfo({
          sid: "2888",
          name: "新光金",
          close: 11.8,
          is_delisted: true,
        }),
      },
      sid: "2888",
    });
    expect(screen.queryByText(/今天的成交價應在/)).not.toBeInTheDocument();
  });
});

describe("weekend dates", () => {
  test("[REC-R26.1] warns about a Sunday", async () => {
    renderTradeEditor({ isNarrow: true });
    await user.click(within(step("交易日期")).getByRole("button"));
    fireEvent.change(dateInput("交易日期"), { target: { value: "2026-11-22" } });
    expect(
      screen.getByText("11/22（日）是週日，台股沒有開盤，請確認交易日期。"),
    ).toBeInTheDocument();
    await user.click(within(step("成交")).getByRole("button"));
    expect(within(step("交易日期")).getByText("這天台股沒有開盤")).toBeInTheDocument();
  });

  test("[REC-R26.2] warns about a Saturday", () => {
    renderDividendEditor();
    fireEvent.change(dateInput("入帳日期"), { target: { value: "2026-11-21" } });
    expect(
      screen.getByText("11/21（六）是週六，台股沒有開盤，請確認入帳日期。"),
    ).toBeInTheDocument();
  });
});

describe("stock field", () => {
  test("[MKT-R20.1] fills the field with the chosen search result", async () => {
    renderTradeEditor();
    await searchAndSelect("2330");
    const chosen = screen.getByRole("button", { name: "台積電2330更換" });
    expect(chosen).toHaveTextContent("台積電");
    expect(chosen).toHaveTextContent("2330");
    expect(within(chosen).getByText("更換")).toBeVisible();
  });

  test("keeps 「重試」 when the keyboard moves the focus to it", async () => {
    renderTradeEditor();
    const search = await failStockSearch();

    await user.tab();
    advance(150);
    expect(screen.getByRole("button", { name: "重試" })).toHaveFocus();
    expect(screen.getByText("目前無法搜尋股票，請稍後再試。")).toBeVisible();
    expect(screen.queryByText("請從搜尋結果選擇一檔股票")).not.toBeInTheDocument();

    search.recover();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("option", { name: /2330/ })).toBeVisible();
    expect(stockInput()).toHaveFocus();

    await user.click(field("成交單價"));
    advance(150);
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  test("highlights the first result again when the focus returns", async () => {
    renderTradeEditor();
    await user.type(stockInput(), "23");
    advance(300);
    await screen.findAllByRole("option");
    await user.keyboard("{ArrowDown}");
    await user.click(field("成交單價"));
    advance(150);
    expect(stockInput()).not.toHaveAttribute("aria-activedescendant");

    await user.click(stockInput());
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  });

  test("[MKT-R21.5] picks no stock of the previous text while it searches", async () => {
    renderTradeEditor();
    await user.type(stockInput(), "2330");
    advance(300);
    await screen.findByRole("option", { name: /2330/ });

    await user.clear(stockInput());
    await user.type(stockInput(), "2317{Enter}");
    expect(screen.getByText("正在搜尋股票")).toBeVisible();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(stockInput()).toHaveValue("2317");
  });

  test("offers 「重試」 again when the focus returns", async () => {
    renderTradeEditor();
    await failStockSearch();
    await user.click(field("成交單價"));
    advance(150);
    expect(within(step("股票")).getByText("請從搜尋結果選擇一檔股票")).toBeVisible();
    expect(screen.queryByRole("button", { name: "重試" })).not.toBeInTheDocument();

    await user.click(stockInput());
    expect(screen.getByText("目前無法搜尋股票，請稍後再試。")).toBeVisible();
    expect(screen.getByRole("button", { name: "重試" })).toBeVisible();
    expect(within(step("股票")).getByText("請從搜尋結果選擇一檔股票")).toBeVisible();
  });

  test("[MKT-R20.2] keeps the field empty when the search is left unchosen", async () => {
    renderTradeEditor();
    await user.type(stockInput(), "2330");
    advance(300);
    await screen.findByRole("option", { name: /2330/ });
    await user.click(field("成交單價"));
    advance(150);
    expect(screen.queryByRole("button", { name: /更換$/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    expect(within(step("股票")).getByText("請從搜尋結果選擇一檔股票")).toBeVisible();
  });

  test("[MKT-R20.3] shows the stock again when the search is left empty", async () => {
    const record = trade("2330", "2024-03-01", 1000, 600);
    renderTradeEditor({ record, trades: [record] });
    await user.click(screen.getByRole("button", { name: /更換$/ }));
    await user.click(field("成交單價"));
    advance(150);
    expect(screen.getByRole("button", { name: "台積電2330更換" })).toBeInTheDocument();
  });

  test("[MKT-R20.4] does not save search text that was not chosen", async () => {
    const record = trade("2330", "2024-03-01", 1000, 600);
    renderTradeEditor({ record, trades: [record] });
    await user.click(screen.getByRole("button", { name: /更換$/ }));
    await user.type(stockInput(), "2317");
    await submit("儲存變更");
    advance(150);
    expect(screen.getByText("請從搜尋結果選擇一檔股票")).toBeInTheDocument();
    expect(stockInput()).toHaveValue("2317");
    expect(mockSaveTradeRecord).not.toHaveBeenCalled();
  });
});

describe("dragging the narrow page", () => {
  test("closes the keyboard", async () => {
    // Otherwise the page scrolls above the keyboard with the summary riding on top.
    renderTradeEditor({ isNarrow: true });
    await searchAndSelect("2330");
    await user.click(field("成交股數"));
    dragByTouch(document.body, [200, 400], [200, 300]);
    expect(field("成交股數")).not.toHaveFocus();
  });

  test("keeps the stock list open while it is dragged", async () => {
    // The list closes when the stock field loses the focus.
    renderTradeEditor({ isNarrow: true, trades: [trade("2330", "2026-11-01", 1000)] });
    await user.click(stockInput());
    dragByTouch(screen.getByRole("option", { name: /2330/ }), [200, 400], [200, 300]);
    advance(150);
    expect(stockInput()).toHaveFocus();
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  test("keeps the keyboard in the editor dialog", async () => {
    renderTradeEditor({ isNarrow: false });
    await searchAndSelect("2330");
    await user.click(field("成交股數"));
    dragByTouch(document.body, [200, 400], [200, 300]);
    expect(field("成交股數")).toHaveFocus();
  });
});

describe("cash dividend editor", () => {
  async function fillDividend(sid: string, amount?: string): Promise<void> {
    await searchAndSelect(sid);
    if (amount) await user.type(field("入帳金額"), amount);
  }

  test("[REC-R2.1] adds a cash dividend", async () => {
    renderDividendEditor();
    await fillDividend("2330");
    fireEvent.change(dateInput("入帳日期"), { target: { value: "2024-07-15" } });
    await user.type(field("入帳金額"), "1500");
    await submit("新增現金股利");
    expect(await screen.findByText("已新增現金股利")).toBeInTheDocument();
    expect(mockSaveCashDividend).toHaveBeenCalledWith("create", {
      sid: "2330",
      deal_time: "2024-07-15",
      cash_dividend: 1500,
    });
  });

  test("[REC-R2.2] points at the missing amount", async () => {
    renderDividendEditor({ isNarrow: true });
    await fillDividend("2330");
    await submit("新增現金股利");
    expect(within(step("入帳金額")).getByText("請填寫入帳金額")).toBeInTheDocument();
    expect(field("入帳金額")).toBeVisible();
    expect(mockSaveCashDividend).not.toHaveBeenCalled();
  });

  test("[REC-R2.3] shows a future date at once", async () => {
    renderDividendEditor({ isNarrow: true });
    await user.click(within(step("入帳日期")).getByRole("button"));
    fireEvent.change(dateInput("入帳日期"), { target: { value: "2026-11-25" } });
    expect(
      within(step("入帳日期")).getByText("入帳日期不能晚於今天"),
    ).toBeInTheDocument();
  });

  test("lists what is missing when the editor opens", () => {
    renderDividendEditor();
    expect(within(summary()).getByText("還沒填：股票、入帳金額")).toBeInTheDocument();
  });

  test("[REC-R2.4] ignores a decimal point and a minus sign", async () => {
    renderDividendEditor();
    await user.type(field("入帳金額"), "1500.-");
    expect(field("入帳金額")).toHaveValue("1,500");
  });

  test("keeps the caret in place when Backspace deletes a thousands separator", async () => {
    renderDividendEditor();
    const input = field("入帳金額");
    await user.type(input, "1000");
    const setNativeValue = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;

    const frameCallbacks: ((time: number) => void)[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frameCallbacks.push(callback);
      return frameCallbacks.length;
    });

    // Backspace right after the comma of 1,000.
    setNativeValue?.call(input, "1000");
    input.setSelectionRange(1, 1);
    fireEvent.input(input);
    frameCallbacks.forEach((callback) => callback(0));
    expect(input).toHaveValue("1,000");
    expect(input.selectionStart).toBe(1);
  });

  test("writes the held shares next to a search result", async () => {
    renderDividendEditor({ trades: [trade("2330", "2026-11-20", 2000)] });
    await user.type(stockInput(), "2330");
    advance(300);
    expect(await screen.findByRole("option", { name: /2330/ })).toHaveTextContent(
      "庫存 2 張",
    );
  });

  test("[REC-R8.2] edits a cash dividend", async () => {
    const record = dividend("2330", "2024-07-15", 1500);
    const { hideModal } = renderDividendEditor({ record, dividends: [record] });
    await user.clear(field("入帳金額"));
    await user.type(field("入帳金額"), "1800");
    await submit("儲存變更");
    await waitFor(() => expect(hideModal).toHaveBeenCalled());
    expect(mockSaveCashDividend.mock.calls[0][1]).toMatchObject({
      id: record.id,
      cash_dividend: 1800,
    });
  });

  test("[REC-R12.7] keeps the date for another cash dividend", async () => {
    renderDividendEditor();
    await fillDividend("2330");
    fireEvent.change(dateInput("入帳日期"), { target: { value: "2026-07-15" } });
    await user.type(field("入帳金額"), "1500");
    await submit("新增現金股利");
    await screen.findByText("已新增現金股利");
    await user.click(screen.getByRole("button", { name: "再記一筆" }));
    expect(screen.getByRole("heading", { name: "新增現金股利" })).toBeInTheDocument();
    expect(stockInput()).toHaveValue("");
    expect(field("入帳金額")).toHaveValue("");
    expect(dateInput("入帳日期")).toHaveValue("2026-07-15");
  });

  test("[REC-R21.5] opens the stock step first", () => {
    renderDividendEditor({ isNarrow: true });
    expect(within(step("股票")).getByRole("combobox")).toBeVisible();
    expect(within(step("入帳日期")).getByRole("button")).toHaveTextContent(
      "11/24（二）",
    );
    expect(within(step("入帳金額")).getByRole("button")).toHaveTextContent("還沒填");
  });

  test("[REC-R21.7] flags collapsed steps with problems", async () => {
    renderDividendEditor({ isNarrow: true });
    await submit("新增現金股利");
    expect(within(step("股票")).getByText("請選擇股票")).toBeVisible();
    expect(
      within(within(step("入帳金額")).getByRole("button")).getByText("請填寫入帳金額"),
    ).toBeInTheDocument();
  });

  test("[REC-R22.4] lists holdings", async () => {
    renderDividendEditor({
      trades: [trade("2330", "2026-11-01", 2000), trade("00878", "2026-11-01", 5000)],
    });
    await user.click(stockInput());
    expect(screen.getByText("持股")).toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("00878");
    expect(options[1]).toHaveTextContent("2330");
  });

  test("[REC-R23.6] adds the amount to the total dividend", async () => {
    renderDividendEditor({ dividends: [dividend("2330", "2025-07-15", 9000)] });
    await fillDividend("2330", "4450");
    expect(getByCombinedText("入帳金額4,450元", summary())).toBeInTheDocument();
    expect(
      getByCombinedText("2330 累計現金股利9,000→13,450元", summary()),
    ).toBeInTheDocument();
  });

  test("[REC-R23.7] replaces the edited amount in the total dividend", async () => {
    const record = dividend("2330", "2025-07-15", 1500);
    renderDividendEditor({
      record,
      dividends: [dividend("2330", "2024-07-15", 7500), record],
    });
    await user.clear(field("入帳金額"));
    await user.type(field("入帳金額"), "1800");
    expect(
      getByCombinedText("2330 累計現金股利9,000→9,300元", summary()),
    ).toBeInTheDocument();
  });

  test("[REC-R23.9] waits for the amount", async () => {
    renderDividendEditor({ dividends: [dividend("2330", "2025-07-15", 9000)] });
    await fillDividend("2330");
    expect(
      getByCombinedText("入帳金額填好入帳金額後顯示", summary()),
    ).toBeInTheDocument();
    expect(
      getByCombinedText("2330 累計現金股利9,000元", summary()),
    ).toBeInTheDocument();
  });
});

describe("no network while editing", () => {
  let network: ReturnType<typeof mockNetworkStatus>;

  function renderWithOfflineNotice(): void {
    renderEditor(
      <>
        <TradeRecordEditor hideModal={vi.fn()} presentation="page" />
        <OfflineNotice narrowPlacement="bottom" />
      </>,
      { isNarrow: true },
    );
  }

  beforeEach(() => {
    network = mockNetworkStatus();
    network.setOnline(true);
  });

  afterEach(() => {
    network.setOnline(true);
  });

  test("[ACCT-R18.14] keeps the form usable while there is no network", async () => {
    renderWithOfflineNotice();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1000");

    network.setOnline(false);
    advance(2999);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    advance(1);
    expect(screen.getByRole("status")).toHaveTextContent("沒有網路連線");

    advance(2000);
    await user.clear(field("成交股數"));
    await user.type(field("成交股數"), "2000");
    network.setOnline(true);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(stepSummary("股票")).toContain("2330 台積電");
    expect(field("成交股數")).toHaveValue("2,000");
  });

  test("[ACCT-R18.20] waits for the on-screen keyboard to close", async () => {
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(
      window.innerHeight,
    );
    const keyboard = Object.assign(new EventTarget(), {
      height: window.innerHeight - 300,
      offsetTop: 0,
      scale: 1,
    });
    vi.stubGlobal("visualViewport", keyboard);
    renderWithOfflineNotice();
    await searchAndSelect("2330");
    await user.type(field("成交股數"), "1");

    network.setOnline(false);
    advance(5000);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    act(() => {
      keyboard.height = window.innerHeight;
      keyboard.dispatchEvent(new Event("resize"));
    });
    expect(screen.getByRole("status")).toHaveTextContent("沒有網路連線");
  });
});

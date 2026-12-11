import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DataRouter } from "react-router-dom";
import { expect, vi } from "vitest";

import { store } from "../redux/store";
import type {
  Account,
  CashDividendRecord,
  StockInfo,
  TradePlan,
  TradeRecord,
} from "../types";
import { acceptCurrentSession, SESSION_VERSION_KEY } from "../utils/session";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import { renderApp } from "./app";
import { type FetchStub, type RecordedRequest, stubFetch } from "./fetch";
import { mockViewport, type Viewport } from "./viewport";
import { computeTradeRecordState } from "./worker";

/** The stocks the stub backend's stock list holds, by stock ID. */
export const COMPANY_NAMES: Readonly<Record<string, string>> = {
  "2330": "台積電",
  "2317": "鴻海",
  "2002": "中鋼",
  "0050": "元大台灣50",
};

/** A Standard plan account, whose market data refreshes every 30 seconds. */
export const STANDARD_ACCOUNT: Account = {
  ...TEST_ACCOUNT,
  subscription: { plan: "standard", market_refresh_interval_seconds: 30 },
};

export interface AccountRecords {
  tradeRecords?: TradeRecord[];
  cashDividendRecords?: CashDividendRecord[];
  tradePlans?: TradePlan[];

  /** What `market/current-stock-info` returns; a stock left out has no quote. */
  quotes?: Record<string, StockInfo>;
}

/** What the stub backend holds, which the app's requests read and change. */
export interface RecordsBackend {
  readonly tradeRecords: TradeRecord[];
  readonly cashDividendRecords: CashDividendRecord[];
  readonly tradePlans: TradePlan[];
  quotes: Record<string, StockInfo>;

  /** Saves a trade record as a `post trade-records` from another device does. */
  createTradeRecord: (fields: Omit<TradeRecord, "id" | "company_name">) => TradeRecord;

  /** Deletes a trade record as a `delete trade-records/<id>` from another device does. */
  deleteTradeRecord: (id: number) => void;
}

/** A quote of `sid` as `market/current-stock-info` returns it. */
export function makeQuote(sid: string, close: number, fluctPrice = 0): StockInfo {
  return {
    sid,
    name: COMPANY_NAMES[sid],
    quantity: 1000,
    close,
    fluct_price: fluctPrice,
    date: "2026-10-21",
    security_type: "stock",
  };
}

let nextId = 1000;

function parseBody(request: RecordedRequest): Record<string, unknown> {
  return request.body as Record<string, unknown>;
}

/**
 * Answers, on `backend`, the requests that the logged-in app sends for one account's
 * records, plans and favorites, the market index, and the quotes, names and search
 * of the stocks in `COMPANY_NAMES`, as the backend does: what a request saves or
 * deletes, the following requests read. Trade records sync by revision as
 * `trade-records?since_revision=<n>` does. A test that needs another answer, such as
 * a failed save, sets it with `backend.on` afterwards, which replaces the rule.
 */
export function stubRecordsBackend(
  backend: FetchStub,
  initial: AccountRecords = {},
): RecordsBackend {
  const tradeRecords = [...(initial.tradeRecords ?? [])];
  const cashDividendRecords = [...(initial.cashDividendRecords ?? [])];
  const tradePlans = [...(initial.tradePlans ?? [])];
  const changes: { revision: number; id: number; isDeleted: boolean }[] = [];
  const records: RecordsBackend = {
    tradeRecords,
    cashDividendRecords,
    tradePlans,
    quotes: { ...initial.quotes },
    createTradeRecord: (fields) => {
      const record = {
        ...fields,
        id: nextId++,
        company_name: COMPANY_NAMES[fields.sid],
      };
      tradeRecords.push(record);
      logChange(record.id, false);
      answerTradeRecord(record.id);
      return record;
    },
    deleteTradeRecord: (id) => {
      tradeRecords.splice(
        tradeRecords.findIndex((record) => record.id === id),
        1,
      );
      logChange(id, true);
    },
  };

  const logChange = (id: number, isDeleted: boolean): void => {
    changes.push({ revision: changes.length + 1, id, isDeleted });
  };
  // Newest first, and within a day, the last added first, as the backend sorts them.
  const sortTradeRecords = (list: TradeRecord[]): TradeRecord[] =>
    [...list].sort((a, b) => b.deal_time.localeCompare(a.deal_time) || b.id - a.id);

  backend.on("get", "trade-records", (request) => {
    const since = request.query.get("since_revision");
    const lastRevision = changes.length;
    if (since === null) {
      return {
        body: {
          last_revision: lastRevision,
          updates: sortTradeRecords(tradeRecords),
          deletes: [],
          is_full_snapshot: true,
        },
      };
    }
    const later = changes.filter((change) => change.revision > Number(since));
    const deletedIds = later.filter((change) => change.isDeleted).map(({ id }) => id);
    const updatedIds = new Set(later.map(({ id }) => id));
    return {
      body: {
        last_revision: lastRevision,
        updates: sortTradeRecords(
          tradeRecords.filter((record) => updatedIds.has(record.id)),
        ),
        deletes: deletedIds,
        is_full_snapshot: false,
      },
    };
  });
  backend.on("post", "trade-records", (request) => {
    const body = parseBody(request);
    const record = records.createTradeRecord({
      sid: String(body.sid),
      deal_time: String(body.deal_time),
      deal_price: Number(body.deal_price),
      deal_quantity: Number(body.deal_quantity),
      handling_fee: Number(body.handling_fee),
    });
    return { body: record };
  });
  const answerTradeRecord = (id: number): void => {
    backend.on("post", `trade-records/${id}`, (request) => {
      const body = parseBody(request);
      const index = tradeRecords.findIndex((record) => record.id === id);
      tradeRecords[index] = {
        id,
        sid: String(body.sid),
        company_name: COMPANY_NAMES[String(body.sid)],
        deal_time: String(body.deal_time),
        deal_price: Number(body.deal_price),
        deal_quantity: Number(body.deal_quantity),
        handling_fee: Number(body.handling_fee),
      };
      logChange(id, false);
      return { body: tradeRecords[index] };
    });
    backend.on("delete", `trade-records/${id}`, () => {
      records.deleteTradeRecord(id);
      return {};
    });
  };
  tradeRecords.forEach(({ id }) => answerTradeRecord(id));

  backend.on("get", "cash-dividends", () => ({ body: { data: cashDividendRecords } }));
  const answerCashDividendRecord = (id: number): void => {
    backend.on("post", `cash-dividends/${id}`, (request) => {
      const body = parseBody(request);
      const index = cashDividendRecords.findIndex((record) => record.id === id);
      cashDividendRecords[index] = {
        id,
        sid: String(body.sid),
        company_name: COMPANY_NAMES[String(body.sid)],
        deal_time: String(body.deal_time),
        cash_dividend: Number(body.cash_dividend),
      };
      return { body: cashDividendRecords[index] };
    });
  };
  backend.on("post", "cash-dividends", (request) => {
    const body = parseBody(request);
    const record: CashDividendRecord = {
      id: nextId++,
      sid: String(body.sid),
      company_name: COMPANY_NAMES[String(body.sid)],
      deal_time: String(body.deal_time),
      cash_dividend: Number(body.cash_dividend),
    };
    cashDividendRecords.push(record);
    answerCashDividendRecord(record.id);
    return { body: record };
  });
  cashDividendRecords.forEach(({ id }) => answerCashDividendRecord(id));

  backend.on("get", "trade-plans", () => ({ body: { data: tradePlans } }));
  const answerTradePlan = (id: string): void => {
    backend.on("post", `trade-plans/${id}`, (request) => {
      const body = parseBody(request);
      const index = tradePlans.findIndex((plan) => plan.id === id);
      tradePlans[index] = {
        id,
        sid: String(body.sid),
        company_name: COMPANY_NAMES[String(body.sid)],
        plan_type: body.plan_type as TradePlan["plan_type"],
        target_price: Number(body.target_price),
        target_quantity: Number(body.target_quantity),
      };
      return { body: tradePlans[index] };
    });
  };
  backend.on("post", "trade-plans", (request) => {
    const body = parseBody(request);
    const plan: TradePlan = {
      id: String(nextId++),
      sid: String(body.sid),
      company_name: COMPANY_NAMES[String(body.sid)],
      plan_type: body.plan_type as TradePlan["plan_type"],
      target_price: Number(body.target_price),
      target_quantity: Number(body.target_quantity),
    };
    tradePlans.push(plan);
    answerTradePlan(plan.id);
    return { body: plan };
  });
  tradePlans.forEach(({ id }) => answerTradePlan(id));

  backend.on("get", "favorites", { body: { data: [] } });
  backend.on("get", "handling-fee/discount", { body: { data: [] } });
  backend.on("get", "market/market-index", {
    body: { tse: {}, otc: {}, date: null, dates: { tse: null, otc: null } },
  });
  backend.on("get", "market/current-stock-info", (request) => {
    const sids = (request.query.get("sids") ?? "").split(",");
    return {
      body: Object.fromEntries(
        sids
          .filter((sid) => sid in records.quotes)
          .map((sid) => [sid, records.quotes[sid]]),
      ),
    };
  });
  // A stock's details page: no trades yet today, and no company profile.
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
  backend.on("get", "market/search", (request) => {
    const keyword = request.query.get("keyword") ?? "";
    return {
      body: {
        data: Object.entries(COMPANY_NAMES)
          .filter(([sid, name]) => sid.startsWith(keyword) || name.includes(keyword))
          .map(([sid, name]) => ({ sid, name })),
      },
    };
  });
  backend.on("get", "market/company-names", (request) => ({
    body: Object.fromEntries(
      (request.query.get("sids") ?? "")
        .split(",")
        .filter((sid) => sid in COMPANY_NAMES)
        .map((sid) => [sid, COMPANY_NAMES[sid]]),
    ),
  }));
  return records;
}

// The histogram worker of a stock's details page, run on the page as
// `computeTradeRecordState` runs the trade records worker. Each worker sets the page's
// `onmessage` when it loads, so this one is loaded here, once and in order, and the
// trade records worker's handler, which `computeTradeRecordState` calls, is put back.
await import("../workers/tradeRecordWorker");
const tradeRecordWorkerHandler = window.onmessage;
await import("../workers/histogramChartWorker");
const histogramWorkerHandler = window.onmessage;
window.onmessage = tradeRecordWorkerHandler;

/** What the stock details page's histogram worker posts for `message`. */
function runHistogramWorker(message: unknown): unknown {
  const postMessage = vi.spyOn(window, "postMessage").mockImplementation(() => {});
  histogramWorkerHandler?.call(window, new MessageEvent("message", { data: message }));
  const reply = postMessage.mock.calls[0][0];
  postMessage.mockRestore();
  return reply;
}

/**
 * Stands in for `Worker`, which jsdom lacks, by running the app's workers on the page:
 * every message is answered with what the worker that the page loaded posts for it.
 */
function stubAppWorkers(): void {
  vi.stubGlobal(
    "Worker",
    class {
      public onmessage: ((event: { data: unknown }) => void) | null = null;
      private readonly url: string;
      public constructor(url: URL | string) {
        this.url = String(url);
      }
      public postMessage(message: unknown): void {
        const reply = this.url.includes("histogramChartWorker")
          ? Promise.resolve(runHistogramWorker(message))
          : computeTradeRecordState(message as TradeRecord[]);
        void reply.then((data) => this.onmessage?.({ data }));
      }
      public terminate(): void {}
    },
  );
}

/**
 * Renders the whole app at `path` for a logged-in `account` (a Free plan one by
 * default) whose backend holds `records` (see `stubRecordsBackend`), on `viewport`.
 * The app's workers run on the page, since jsdom has no Worker.
 */
export function renderAppWithRecords(
  path: string,
  {
    viewport,
    account = TEST_ACCOUNT,
    ...records
  }: AccountRecords & { viewport: Viewport; account?: Account },
): { router: DataRouter; backend: FetchStub; records: RecordsBackend } {
  mockViewport(viewport);
  // The views a page keeps for the history entries of the tab's session, such as a
  // list's search text, outlive the test in memory, so the test logs in to a session
  // of its own, which starts without them as a newly opened tab does.
  localStorage.setItem(SESSION_VERSION_KEY, crypto.randomUUID());
  acceptCurrentSession();
  stubAppWorkers();
  const backend = stubFetch();
  stubLoginState(backend, account);
  const recordsBackend = stubRecordsBackend(backend, records);
  const router = renderApp(path);
  return { router, backend, records: recordsBackend };
}

const user = userEvent.setup();

/** Waits until the app has loaded the account's records and plans. */
export async function waitForAccountRecords(appStore = store): Promise<void> {
  await waitFor(() => {
    const { tradeRecord, cashDividend, tradePlan } = appStore.getState();
    expect(tradeRecord.hasLoaded && cashDividend.hasLoaded && tradePlan.hasLoaded).toBe(
      true,
    );
  });
}

/** Picks a stock in an editor's 股票 step by typing its ID. */
export async function chooseStock(sid: string): Promise<void> {
  await user.type(screen.getByRole("combobox"), sid);
  await user.click(await screen.findByRole("option", { name: new RegExp(sid, "u") }));
}

export const findSidebar = (): Promise<HTMLElement> =>
  screen.findByRole("navigation", { name: "主選單" });

/** Opens one of the sidebar's 「新增」 menu items through the button beside 「新增」. */
export async function openSidebarMenuItem(label: string): Promise<HTMLElement> {
  const addButton = within(await findSidebar()).getByRole("button", { name: "新增" });
  const [menuButton] = within(addButton).getAllByRole("button");
  await user.click(menuButton);
  await user.click(within(addButton).getByRole("button", { name: label }));
  return screen.findByRole("dialog");
}

/** Opens a page from the narrow layout's 「新增或搜尋」 button. */
export async function openFromSpeedDial(label: string): Promise<void> {
  const trigger = await screen.findByRole("button", { name: "新增或搜尋" });
  await user.click(trigger);
  // The page may have a button of the same name, such as a stock's details page.
  let speedDial = trigger.parentElement as HTMLElement;
  while (!within(speedDial).queryByRole("button", { name: label })) {
    speedDial = speedDial.parentElement as HTMLElement;
  }
  await user.click(within(speedDial).getByRole("button", { name: label }));
}

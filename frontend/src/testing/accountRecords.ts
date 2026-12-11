import { waitFor } from "@testing-library/react";
import type { DataRouter } from "react-router-dom";
import { expect } from "vitest";

import loadingScreenStyles from "../components/LoadingScreen/LoadingScreen.module.scss";
import type {
  Account,
  CashDividendRecord,
  StockInfo,
  TradePlan,
  TradeRecord,
} from "../types";
import { stubLoginState, TEST_ACCOUNT } from "./account";
import { renderApp } from "./app";
import { type FetchStub, stubFetch } from "./fetch";
import { stubMainStartup } from "./mainStartup";
import { mockViewport, type Viewport } from "./viewport";

/** The stocks the stub backend's stock list holds, by stock ID. */
export const SID_TO_COMPANY_NAME: Readonly<Record<string, string>> = {
  "2330": "台積電",
  "2317": "鴻海",
  "2002": "中鋼",
  "0050": "元大台灣50",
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

  /** The quotes `market/current-stock-info` answers with; change them in place. */
  readonly quotes: Record<string, StockInfo>;

  /** Saves a trade record as a `post trade-records` from another device does. */
  createTradeRecord: (fields: Omit<TradeRecord, "id" | "company_name">) => TradeRecord;

  /** Deletes a trade record as a `delete trade-records/<id>` from another device does. */
  deleteTradeRecord: (id: number) => void;
}

/** A quote of `sid` as `market/current-stock-info` returns it. */
export function makeQuote(sid: string, close: number, fluctPrice = 0): StockInfo {
  return {
    sid,
    name: SID_TO_COMPANY_NAME[sid],
    quantity: 1000,
    close,
    fluct_price: fluctPrice,
    date: "2026-10-21",
    security_type: "stock",
  };
}

let nextId = 1000;

/**
 * Answers, on `backend`, what `stubMainStartup` answers when `Main` opens, with one
 * account's records, plans and `quotes` in place of an empty account's, and the
 * names, search and details pages of the stocks in `SID_TO_COMPANY_NAME`, as the
 * backend does: the following requests read what a request adds or updates, and
 * what `delete trade-records/<id>` deletes (deleting a cash dividend or a plan is not
 * answered). Trade records sync by revision as `trade-records?since_revision=<n>`
 * does. A test that needs another answer, such as a failed save, sets it with
 * `backend.on` afterwards, which replaces the rule.
 */
export function stubRecordsBackend(
  backend: FetchStub,
  initial: AccountRecords = {},
): RecordsBackend {
  const tradeRecords = [...(initial.tradeRecords ?? [])];
  const cashDividendRecords = [...(initial.cashDividendRecords ?? [])];
  const tradePlans = [...(initial.tradePlans ?? [])];
  const quotes = { ...initial.quotes };
  // Its quote answer reads `quotes` at each request, so a change shows at the next.
  stubMainStartup(backend, { quotes });
  const changes: { revision: number; id: number; isDeleted: boolean }[] = [];
  const records: RecordsBackend = {
    tradeRecords,
    cashDividendRecords,
    tradePlans,
    quotes,
    createTradeRecord: (fields) => {
      const record = {
        ...fields,
        id: nextId++,
        company_name: SID_TO_COMPANY_NAME[fields.sid],
      };
      tradeRecords.push(record);
      logChange(record.id, false);
      answerTradeRecord(record.id);
      return record;
    },
    deleteTradeRecord: (id) => {
      const index = tradeRecords.findIndex((record) => record.id === id);
      if (index === -1) throw new Error(`The stub backend has no trade record ${id}`);
      tradeRecords.splice(index, 1);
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
    const body = request.body as Record<string, unknown>;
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
      const body = request.body as Record<string, unknown>;
      const index = tradeRecords.findIndex((record) => record.id === id);
      tradeRecords[index] = {
        id,
        sid: String(body.sid),
        company_name: SID_TO_COMPANY_NAME[String(body.sid)],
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
      const body = request.body as Record<string, unknown>;
      const index = cashDividendRecords.findIndex((record) => record.id === id);
      cashDividendRecords[index] = {
        id,
        sid: String(body.sid),
        company_name: SID_TO_COMPANY_NAME[String(body.sid)],
        deal_time: String(body.deal_time),
        cash_dividend: Number(body.cash_dividend),
      };
      return { body: cashDividendRecords[index] };
    });
  };
  backend.on("post", "cash-dividends", (request) => {
    const body = request.body as Record<string, unknown>;
    const record: CashDividendRecord = {
      id: nextId++,
      sid: String(body.sid),
      company_name: SID_TO_COMPANY_NAME[String(body.sid)],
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
      const body = request.body as Record<string, unknown>;
      const index = tradePlans.findIndex((plan) => plan.id === id);
      tradePlans[index] = {
        id,
        sid: String(body.sid),
        company_name: SID_TO_COMPANY_NAME[String(body.sid)],
        plan_type: body.plan_type as TradePlan["plan_type"],
        target_price: Number(body.target_price),
        target_quantity: Number(body.target_quantity),
      };
      return { body: tradePlans[index] };
    });
  };
  backend.on("post", "trade-plans", (request) => {
    const body = request.body as Record<string, unknown>;
    const plan: TradePlan = {
      id: String(nextId++),
      sid: String(body.sid),
      company_name: SID_TO_COMPANY_NAME[String(body.sid)],
      plan_type: body.plan_type as TradePlan["plan_type"],
      target_price: Number(body.target_price),
      target_quantity: Number(body.target_quantity),
    };
    tradePlans.push(plan);
    answerTradePlan(plan.id);
    return { body: plan };
  });
  tradePlans.forEach(({ id }) => answerTradePlan(id));

  // A stock's details page: no trades yet today, and no company profile.
  backend.on("get", "market/intraday-prices", { body: { date: null } });
  backend.on("get", "market/historical-prices", { body: { data: [] } });
  backend.on("get", "stock-memo/company-info", { body: {} });
  backend.on("get", "market/search", (request) => {
    const keyword = request.query.get("keyword") ?? "";
    return {
      body: {
        data: Object.entries(SID_TO_COMPANY_NAME)
          .filter(([sid, name]) => sid.startsWith(keyword) || name.includes(keyword))
          .map(([sid, name]) => ({ sid, name })),
      },
    };
  });
  backend.on("get", "market/company-names", (request) => ({
    body: Object.fromEntries(
      (request.query.get("sids") ?? "")
        .split(",")
        .filter((sid) => sid in SID_TO_COMPANY_NAME)
        .map((sid) => [sid, SID_TO_COMPANY_NAME[sid]]),
    ),
  }));
  return records;
}

/**
 * Renders the whole app at `path` for a logged-in `account` (a Free plan one by
 * default) whose backend holds `records` (see `stubRecordsBackend`), on `viewport`.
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
  const backend = stubFetch();
  stubLoginState(backend, account);
  const recordsBackend = stubRecordsBackend(backend, records);
  const router = renderApp(path);
  return { router, backend, records: recordsBackend };
}

/**
 * Waits until the logged-in app has loaded the account: `Main` covers the page with
 * its loading screen from the moment it asks `backend` for the account's data until
 * the records, plans and holdings' prices have arrived. `previousLoads` is how many
 * loads `backend` answered before, such as before `reloadApp`.
 */
export async function waitForMainToLoad(
  backend: FetchStub,
  previousLoads = 0,
): Promise<void> {
  await waitFor(
    () => {
      expect(backend.requestsTo("get", "trade-plans").length).toBeGreaterThan(
        previousLoads,
      );
      expect(document.querySelector(`.${loadingScreenStyles.main}`)).toBeNull();
      // The first test of a file also waits for the app's modules to load.
    },
    { timeout: 3000 },
  );
}

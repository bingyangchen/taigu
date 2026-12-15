import type { InventoryLot } from "./stock";

export type TradeSide = "buy" | "sell";

export type QuantityUnit = "lot" | "share";

/** The 收益種類 the earning analysis page shows (PERF-R15). */
export type EarningKind = "total" | "gain" | "cashDividend";

/** Each stock's capital gain by the year it counts in (PERF-R18). */
export type SidYearlyGainMap = { [sid: string]: { [year: string]: number } };

export type TradeRecordState = {
  /** Newest first, and the last added first within a date. */
  tradeRecords: TradeRecord[];

  /** In the order HOLD-R2 handles them. */
  sidTradeRecordsMap: { [sid: string]: TradeRecord[] };

  /** The inventory of each holding (HOLD-R1); a stock the user does not hold has none. */
  sidInventoryMap: { [sid: string]: InventoryLot[] };

  /** The share count of each traded stock (HOLD-R1), below 0 when sells exceed buys. */
  sidSharesMap: { [sid: string]: number };
  sidCashInvestedMap: { [sid: string]: number };
  sidGainMap: { [sid: string]: number };
  sidYearlyGainMap: SidYearlyGainMap;
  totalCashInvested: number;
  grossHandlingFee: number;

  /** The cash invested at the end of each day up to today (PERF-R3). */
  cashInvestedChartData: [string, number][];
  hasLoaded: boolean;

  /** Whether the last request for all the records failed. */
  didLoadFail: boolean;
  isWaiting: boolean;
};

export type ComputedTradeRecordState = Omit<
  TradeRecordState,
  "isWaiting" | "hasLoaded" | "didLoadFail"
>;

export type CashDividendRecord = {
  id: number;
  deal_time: string;
  sid: string;
  company_name: string;
  cash_dividend: number;
};

export type TradePlan = {
  id: string;
  sid: string;
  company_name: string;
  plan_type: TradeSide;
  target_price: number;
  target_quantity: number;
};

export type TradeRecord = {
  id: number;
  deal_time: string;
  sid: string;
  company_name: string;
  deal_price: number;
  deal_quantity: number;
  handling_fee: number;
};

export type TradeRecordSyncResponse = {
  last_revision: number;
  updates: TradeRecord[];
  deletes: number[];
  is_full_snapshot: boolean;
};

export type HandlingFeeDiscount = {
  id: number;
  date: string;
  amount: number;
  memo: string;
};

export type TradeSide = "buy" | "sell";

export type QuantityUnit = "lot" | "share";

/** The 收益種類 the earning analysis page shows (PERF-R15). */
export type EarningKind = "total" | "gain" | "cashDividend";

/** Each stock's capital gain by the year it counts in (PERF-R18). */
export type SidYearlyGainMap = { [sid: string]: { [year: string]: number } };

export type CashDividendRecord = {
  id: number;
  deal_time: string;
  sid: string;
  company_name: string;
  cash_dividend: number;
};

export type TradePlan = {
  id: number;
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

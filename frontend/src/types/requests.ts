export type UpdateAccountInfoRequestBody = { username?: string; avatar_url?: string };

export type UpdateOrCreateMemoRequestBody = { sid: string; note: string };

// The records below take the same body to create one and to update one. An update names
// the record in the URL.

export type CashDividendRecordRequestBody = {
  sid: string;
  deal_time: string;
  cash_dividend: number;
};

export type TradePlanRequestBody = {
  sid: string;
  plan_type: "buy" | "sell";
  target_price: number;
  target_quantity: number;
};

export type TradeRecordRequestBody = {
  sid: string;
  deal_time: string;
  deal_price: number;
  deal_quantity: number;
  handling_fee: number;
};

export type HandlingFeeDiscountRequestBody = {
  date: string;
  amount: number;
  memo?: string;
};

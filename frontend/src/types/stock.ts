/** Shares that one buy left in the inventory, at its deal price (HOLD-R2). */
export type InventoryLot = { quantity: number; price: number };

export type SuggestedStock = { sid: string; name: string; heldShares: number | null };

export type StockSuggestions = { title: string; stocks: SuggestedStock[] };

export type MaterialFact = { date_time: string; title: string; description: string };

export type CompanyInfo = {
  sid: string;
  company_name: string;
  business: string;
  note: string;
  material_facts: MaterialFact[];
};

export type UpdateOrCreateMemoResponse = Omit<CompanyInfo, "material_facts">;

export type SecurityType =
  | "stock"
  | "etf"
  | "bond_etf"
  | "active_bond_etf"
  | "tdr"
  | "reit"
  | "abs"
  | "etn";

/** What both `market/search` and `market/current-stock-info` return of a stock. */
export type StockQuote = {
  sid: string;
  name: string;
  quantity: number;
  close: number;
  fluct_price: number;
  is_delisted: boolean;
};

/** What `market/current-stock-info` returns of a stock. */
export type StockInfo = StockQuote & {
  // The trading date of the quote, null while the stock has none.
  date: string | null;

  // `null` is an unclassified stock.
  security_type: SecurityType | null;
};

export type StockIntradayPrices = {
  date: string | null;
  yesterday_price?: number;
  last_fluct_price?: number;
  [minute: string]: number | string | null | undefined;
};

export type MarketId = "tse" | "otc";

export type MarketIndexHistoricalPricesSyncResponse = {
  data: { date: string; price: number }[];
  last_revision: number;
};

export type MarketIndexIntradayPrices = {
  [minute: number]: number | undefined;
  yesterday_price?: number;
  last_fluct_price?: number;
};

export type MarketIndex = Record<MarketId, MarketIndexIntradayPrices> & {
  // The trading date of each index's prices, null while the index has none.
  dates: Record<MarketId, string | null>;
};

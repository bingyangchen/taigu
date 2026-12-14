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

export type StockInfo = {
  sid: string;
  name: string;
  quantity: number;
  close: number;
  fluct_price: number;

  // The trading date of the quote, null while the stock has none. Only
  // `market/current-stock-info` returns it, and a backend older than this field
  // leaves it out.
  date?: string | null;

  // A backend older than this field leaves it out.
  is_delisted?: boolean;

  // `null` is an unclassified stock. Only `market/current-stock-info` returns it, and
  // a backend older than this field leaves it out.
  security_type?: SecurityType | null;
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
  date: string | null;
  dates?: Record<MarketId, string | null>;
};

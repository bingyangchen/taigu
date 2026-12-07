export type MarketTab = "holding" | "favorites";
export type MarketSortKey =
  | "name"
  | "price"
  | "fluct"
  | "shares"
  | "marketValue"
  | "xirr"
  | "volume";
export type SortDirection = "asc" | "desc";

export interface MarketSort {
  key: MarketSortKey;
  direction: SortDirection;
}

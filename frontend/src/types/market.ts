export type MarketTab = "holding" | "favorites";
export type MarketSortKey =
  | "name"
  | "price"
  | "fluct"
  | "shares"
  | "averageCost"
  | "marketValue"
  | "xirr"
  | "volume";
export type SortDirection = "asc" | "desc";

export interface MarketSort {
  key: MarketSortKey;
  direction: SortDirection;
}

import Env from "../../utils/env";

export type AddOrSearchModalName =
  | "createTradeRecord"
  | "createCashDividendRecord"
  | "createTradePlan"
  | "search";

const nameToPath: Record<AddOrSearchModalName, string> = {
  createTradeRecord: "records/trade/new",
  createCashDividendRecord: "records/cash-dividend/new",
  createTradePlan: "plans/new",
  search: "search",
};

/**
 * The page of a new record's or plan's editor (REC-R11), or the search page (MKT-R17);
 * an editor's page with `sid` opens with that stock chosen.
 */
export function makeAddOrSearchPath<Name extends AddOrSearchModalName>(
  name: Name,
  ...[sid]: Name extends "search" ? [] : [sid?: string]
): string {
  const search = sid ? `?sid=${encodeURIComponent(sid)}` : "";
  return `${Env.frontendRootPath}${nameToPath[name]}${search}`;
}

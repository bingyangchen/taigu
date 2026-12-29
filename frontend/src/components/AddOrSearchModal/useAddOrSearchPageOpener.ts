import { useNavigate } from "react-router-dom";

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
 * Opens the page of a new record's or plan's editor (REC-R11), with `defaultSid` chosen,
 * or the search page (MKT-R17). It does so in every layout, while `useAddOrSearchOpener`
 * opens a modal in the wide one.
 */
export function useAddOrSearchPageOpener(
  defaultSid?: string,
): (name: AddOrSearchModalName, options?: { replace?: boolean }) => void {
  const navigate = useNavigate();
  return (name, { replace } = {}) => {
    const query =
      defaultSid && name !== "search" ? `?sid=${encodeURIComponent(defaultSid)}` : "";
    navigate(`${Env.frontendRootPath}${nameToPath[name]}${query}`, {
      replace,
      // Why it is synchronous: 「螢幕鍵盤」 in docs/specs/architecture/frontend-ui.md.
      flushSync: true,
    });
  };
}

import { createSelector } from "@reduxjs/toolkit";
import { useLocation, useNavigate } from "react-router-dom";

import { useAppSelector } from "../../../redux/hooks";
import { selectAccountLedger } from "../../../redux/slices/TradeRecordSlice";
import type { RootState } from "../../../redux/store";
import type { MarketTab } from "../../../types";
import { getTodayDateString } from "../../../utils/date";
import { makeVisibleMarketSids } from "../../../utils/market";

export type SwitchDirection = "previous" | "next";

export interface StockSwitching {
  /** The stock's place in the list, from 1, or null when the list has left it out. */
  position: number | null;
  count: number;
  canSwitch: Record<SwitchDirection, boolean>;

  /** Does nothing past either end of the list. */
  switchStock: (direction: SwitchDirection) => void;
}

const NO_SIDS: string[] = [];

/**
 * The market tab's list that the page steps through (STOCK-R16), or null at the URL
 * that comes from no list.
 */
export function useStockSwitching(sid: string): StockSwitching | null {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const tab = parseListTab(pathname);
  const sids = useAppSelector((rootState) => getNavigableSids(rootState, tab, sid));
  if (!tab) return null;

  const index = sids.indexOf(sid);
  const directionToSid: Record<SwitchDirection, string | undefined> = {
    previous: index >= 0 ? sids[index - 1] : undefined,
    next: index >= 0 ? sids[index + 1] : undefined,
  };
  return {
    position: index >= 0 ? index + 1 : null,
    count: sids.length,
    canSwitch: {
      previous: directionToSid.previous !== undefined,
      next: directionToSid.next !== undefined,
    },
    switchStock: (direction) => {
      const targetSid = directionToSid[direction];
      if (!targetSid) return;
      const path = pathname.replace(/\/+$/, "").replace(/\/[^/]+$/, `/${targetSid}`);
      navigate(path, { replace: true });
    },
  };
}

function parseListTab(pathname: string): MarketTab | null {
  const [, , tab, sid] = pathname.split("/");
  return sid && (tab === "holding" || tab === "favorites") ? tab : null;
}

/**
 * The searched list, or the whole list when the searched one has left out the current
 * stock. The selector memoizes both, so the same list comes back until the tab's data
 * changes.
 */
function getNavigableSids(
  rootState: RootState,
  tab: MarketTab | null,
  sid: string,
): string[] {
  if (!tab) return NO_SIDS;
  const { marketSearchText, marketTabToSort } = rootState.mainPage;
  const xirrDate =
    marketTabToSort[tab].key === "xirr" ? getTodayDateString() : undefined;
  const sids = selectNavigableSids(rootState, tab, marketSearchText, xirrDate);
  if (sids.includes(sid) || !marketSearchText.trim()) return sids;
  return selectNavigableSids(rootState, tab, "", xirrDate);
}

const selectNavigableSids = createSelector(
  [
    (_state: RootState, tab: MarketTab) => tab,
    (_state: RootState, _tab: MarketTab, searchText: string) => searchText,
    (state: RootState, tab: MarketTab) => state.mainPage.marketTabToSort[tab],
    selectAccountLedger,
    (state: RootState) => state.memo.favorites,
    (state: RootState) => state.stockInfo.sidStockInfoMap,
    (state: RootState) => state.cashDividend.cashDividendRecords,
    // Only a cache key: the annualized returns, and so their order, change every day.
    (_state: RootState, _tab: MarketTab, _searchText: string, xirrDate?: string) =>
      xirrDate,
  ],
  (
    tab,
    searchText,
    sort,
    { sidInventoryMap, sidSharesMap, sidTradeRecordsMap },
    favorites,
    sidStockInfoMap,
    cashDividendRecords,
  ) =>
    makeVisibleMarketSids({
      tab,
      searchText,
      sort,
      sidInventoryMap,
      sidSharesMap,
      favorites,
      sidStockInfoMap,
      sidTradeRecordsMap,
      cashDividendRecords,
    }),
  { memoizeOptions: { maxSize: 2 } },
);

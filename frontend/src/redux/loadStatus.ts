import { createAsyncThunk } from "@reduxjs/toolkit";
import { useState } from "react";

import { useAppDispatch, useAppSelector } from "./hooks";
import { fetchAllCashDividendRecords } from "./slices/CashDividendRecordSlice";
import { fetchAllDiscounts } from "./slices/HandlingFeeDiscountSlice";
import { fetchAllFavorites } from "./slices/MemoSlice";
import { fetchHoldingStockInfo } from "./slices/StockInfoSlice";
import { fetchAllTradePlans } from "./slices/TradePlanSlice";
import { fetchAllTradeRecords } from "./slices/TradeRecordSlice";
import type { RootState } from "./store";

/** The account data that Main loads and a page or an editor uses (REC-R29). */
export type AccountData =
  | "tradeRecords"
  | "cashDividendRecords"
  | "tradePlans"
  | "handlingFeeDiscounts"
  | "favorites";

export type LoadStatus = "loading" | "ready" | "failed";

function getDataLoadState(
  rootState: RootState,
  data: AccountData,
): { hasLoaded: boolean; didLoadFail: boolean } {
  switch (data) {
    case "tradeRecords":
      return rootState.tradeRecord;
    case "cashDividendRecords":
      return rootState.cashDividend;
    case "tradePlans":
      return rootState.tradePlan;
    case "handlingFeeDiscounts":
      return rootState.handlingFeeDiscount;
    case "favorites":
      return {
        hasLoaded: rootState.memo.hasLoadedFavorites,
        didLoadFail: rootState.memo.didFavoritesLoadFail,
      };
  }
}

// Data that has loaded once stays shown when a later request for it fails.
function hasFailed(rootState: RootState, data: AccountData): boolean {
  const { hasLoaded, didLoadFail } = getDataLoadState(rootState, data);
  return !hasLoaded && didLoadFail;
}

export function selectLoadStatus(
  rootState: RootState,
  dataList: readonly AccountData[],
): LoadStatus {
  if (dataList.every((data) => getDataLoadState(rootState, data).hasLoaded)) {
    return "ready";
  }
  return dataList.some((data) => hasFailed(rootState, data)) ? "failed" : "loading";
}

/** Requests again each of the data that failed to load (REC-R29's 「重試」). */
export const reloadFailedData = createAsyncThunk(
  "loadStatus/reloadFailedData",
  async (dataList: readonly AccountData[], { dispatch, getState }): Promise<void> => {
    const rootState = getState() as RootState;
    const accountId = rootState.account.id;
    const requests = dataList
      .filter((data) => hasFailed(rootState, data))
      .map(async (data) => {
        switch (data) {
          case "tradeRecords": {
            const { stockWarehouse } = await dispatch(
              fetchAllTradeRecords(accountId),
            ).unwrap();

            // The holdings' prices, which Main requests after the first load.
            const holdingSids = Object.entries(stockWarehouse)
              .filter(([, warehouse]) => warehouse.length > 0)
              .map(([sid]) => sid);
            await dispatch(fetchHoldingStockInfo(holdingSids));
            return;
          }
          case "cashDividendRecords":
            await dispatch(fetchAllCashDividendRecords());
            return;
          case "tradePlans":
            await dispatch(fetchAllTradePlans());
            return;
          case "handlingFeeDiscounts":
            await dispatch(fetchAllDiscounts());
            return;
          case "favorites":
            await dispatch(fetchAllFavorites());
            return;
        }
      });
    await Promise.allSettled(requests);
  },
);

/**
 * The load status of the data a page or an editor uses, and the retry that its failed
 * state offers. A retry keeps the status "failed", with `isRetrying` set, until its
 * result arrives, so the page does not flash its loading or first-use state.
 */
export function useLoadStatus(dataList: readonly AccountData[]): {
  status: LoadStatus;
  isRetrying: boolean;
  retry: () => Promise<void>;
} {
  const dispatch = useAppDispatch();
  const storedStatus = useAppSelector((rootState) =>
    selectLoadStatus(rootState, dataList),
  );
  const [isRetrying, setIsRetrying] = useState(false);
  const retry = async (): Promise<void> => {
    setIsRetrying(true);
    await dispatch(reloadFailedData(dataList));
    setIsRetrying(false);
  };
  return {
    status: isRetrying && storedStatus === "loading" ? "failed" : storedStatus,
    isRetrying,
    retry,
  };
}

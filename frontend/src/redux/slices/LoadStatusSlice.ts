import { createAsyncThunk, createSlice, isAnyOf } from "@reduxjs/toolkit";

import { useAppDispatch, useAppSelector } from "../hooks";
import type { AppDispatch, RootState } from "../store";
import { fetchAllCashDividendRecords } from "./CashDividendRecordSlice";
import { fetchAllDiscounts } from "./HandlingFeeDiscountSlice";
import { fetchAllFavorites } from "./MemoSlice";
import { fetchHoldingStockInfo } from "./StockInfoSlice";
import { fetchAllTradePlans } from "./TradePlanSlice";
import { fetchAllTradeRecords } from "./TradeRecordSlice";

/** The kinds of the account's data that Main loads and a page or an editor uses (REC-R29). */
export const ACCOUNT_DATA_KINDS = [
  "tradeRecords",
  "cashDividendRecords",
  "tradePlans",
  "handlingFeeDiscounts",
  "favorites",
] as const;

export type AccountDataKind = (typeof ACCOUNT_DATA_KINDS)[number];

export type LoadStatus = "loading" | "ready" | "failed";

/** The retry that a failed load offers, and whether it is running. */
export interface FailedLoad {
  isRetrying: boolean;
  retry: () => void;
}

interface LoadStatusState {
  // A count, since two retries of the same kind may overlap.
  kindToRetryCount: Record<AccountDataKind, number>;
}

const initialState: LoadStatusState = {
  kindToRetryCount: {
    tradeRecords: 0,
    cashDividendRecords: 0,
    tradePlans: 0,
    handlingFeeDiscounts: 0,
    favorites: 0,
  },
};

function getDataLoadState(
  rootState: RootState,
  kind: AccountDataKind,
): { hasLoaded: boolean; didLoadFail: boolean } {
  switch (kind) {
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
function hasFailed(rootState: RootState, kind: AccountDataKind): boolean {
  const { hasLoaded, didLoadFail } = getDataLoadState(rootState, kind);
  return !hasLoaded && didLoadFail;
}

const isRetrying = (rootState: RootState, kind: AccountDataKind): boolean =>
  rootState.loadStatus.kindToRetryCount[kind] > 0;

/**
 * A retry keeps its kinds "failed" until its answer arrives, so no page flashes its
 * loading or first-use state meanwhile.
 */
export function selectLoadStatus(
  rootState: RootState,
  kinds: readonly AccountDataKind[],
): LoadStatus {
  if (kinds.every((kind) => getDataLoadState(rootState, kind).hasLoaded)) {
    return "ready";
  }
  return kinds.some(
    (kind) =>
      !getDataLoadState(rootState, kind).hasLoaded &&
      (hasFailed(rootState, kind) || isRetrying(rootState, kind)),
  )
    ? "failed"
    : "loading";
}

/**
 * Requests one kind of the account's data; the trade records also bring the holdings'
 * prices. Rejects when the data's own request fails; a failed price request keeps the
 * last prices, and the slice records it.
 */
export const fetchAccountData = createAsyncThunk(
  "loadStatus/fetchAccountData",
  async (kind: AccountDataKind, { dispatch, getState }): Promise<void> => {
    switch (kind) {
      case "tradeRecords":
        await dispatch(
          fetchAllTradeRecords((getState() as RootState).account.id),
        ).unwrap();
        await dispatch(fetchHoldingStockInfo());
        return;
      case "cashDividendRecords":
        await dispatch(fetchAllCashDividendRecords()).unwrap();
        return;
      case "tradePlans":
        await dispatch(fetchAllTradePlans()).unwrap();
        return;
      case "handlingFeeDiscounts":
        await dispatch(fetchAllDiscounts()).unwrap();
        return;
      case "favorites":
        await dispatch(fetchAllFavorites()).unwrap();
        return;
    }
  },
);

/**
 * Requests again the data of each of `kinds`. The store drops its result when the
 * account data was cleared meanwhile, so a retry from before then never ends one after.
 */
const retryKinds = createAsyncThunk(
  "loadStatus/retryKinds",
  async (kinds: readonly AccountDataKind[], { dispatch }): Promise<void> => {
    await Promise.allSettled(kinds.map((kind) => dispatch(fetchAccountData(kind))));
  },
);

/** Requests again the data of each of `kinds` that failed to load (REC-R29's 「重試」). */
export const reloadFailedData =
  (kinds: readonly AccountDataKind[]) =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    const failedKinds = kinds.filter((kind) => hasFailed(getState(), kind));
    void dispatch(retryKinds(failedKinds));
  };

const loadStatusSlice = createSlice({
  name: "loadStatus",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(retryKinds.pending, (state, action) => {
        for (const kind of action.meta.arg) state.kindToRetryCount[kind] += 1;
      })
      .addMatcher(
        isAnyOf(retryKinds.fulfilled, retryKinds.rejected),
        (state, action) => {
          for (const kind of action.meta.arg) state.kindToRetryCount[kind] -= 1;
        },
      );
  },
});

/**
 * The load status of the data a page or an editor uses, and, while it has failed, the
 * retry that its failed state offers.
 */
export function useLoadStatus(kinds: readonly AccountDataKind[]): {
  status: LoadStatus;
  failure: FailedLoad | null;
} {
  const dispatch = useAppDispatch();
  const status = useAppSelector((rootState) => selectLoadStatus(rootState, kinds));
  const isRetryingAny = useAppSelector((rootState) =>
    kinds.some((kind) => isRetrying(rootState, kind)),
  );
  return {
    status,
    failure:
      status === "failed"
        ? {
            isRetrying: isRetryingAny,
            retry: () => void dispatch(reloadFailedData(kinds)),
          }
        : null,
  };
}

export default loadStatusSlice.reducer;

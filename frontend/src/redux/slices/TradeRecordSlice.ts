import {
  createAsyncThunk,
  createSelector,
  createSlice,
  original,
} from "@reduxjs/toolkit";

import LocalDatabase, { type CachedTradeRecords } from "../../storage/localDatabase";
import type {
  CreateTradeRecordRequestBody,
  TradeRecord,
  TradeRecordSyncResponse,
  UpdateTradeRecordRequestBody,
} from "../../types";
import Api from "../../utils/api";
import { compareTradeRecords, makeAccountLedger } from "../../utils/ledger";
import {
  assertCurrentSession,
  getDocumentSessionVersion,
  SessionChangedError,
} from "../../utils/session";
import { addItem, readWholeList } from "../lists";
import type { RootState } from "../store";

interface TradeRecordState {
  /** Newest first, and the last added first within a date. */
  tradeRecords: TradeRecord[];
  hasLoaded: boolean;

  /** Whether the last request for all the records failed. */
  didLoadFail: boolean;
}

const initialState: TradeRecordState = {
  tradeRecords: [],
  hasLoaded: false,
  didLoadFail: false,
};

export const fetchAllTradeRecords = createAsyncThunk(
  "tradeRecord/fetchAllTradeRecords",
  async (accountId: string, { getState }): Promise<TradeRecord[]> =>
    await readWholeList(
      () => syncTradeRecords(accountId),
      () => (getState() as RootState).tradeRecord.tradeRecords,
    ),
);

export const createRecord = createAsyncThunk(
  "tradeRecord/createRecord",
  async (requestBody: CreateTradeRecordRequestBody): Promise<TradeRecord> => {
    return await Api.sendRequest("trade-records", "post", JSON.stringify(requestBody));
  },
);

export const updateRecord = createAsyncThunk(
  "tradeRecord/updateRecord",
  async (requestBody: UpdateTradeRecordRequestBody): Promise<TradeRecord> => {
    return await Api.sendRequest(
      `trade-records/${requestBody.id}`,
      "post",
      JSON.stringify(requestBody),
    );
  },
);

export const deleteRecord = createAsyncThunk(
  "tradeRecord/deleteRecord",
  async (id: number): Promise<number> => {
    await Api.sendRequest(`trade-records/${id}`, "delete");
    return id;
  },
);

export const selectAccountLedger = createSelector(
  [(rootState: RootState) => rootState.tradeRecord.tradeRecords],
  makeAccountLedger,
);

export const selectNetHandlingFee = (rootState: RootState): number => {
  const totalDiscount = rootState.handlingFeeDiscount.handlingFeeDiscountRecords.reduce(
    (sum, discount) => sum + discount.amount,
    0,
  );
  return selectAccountLedger(rootState).grossHandlingFee - totalDiscount;
};

const compareNewestFirst = (left: TradeRecord, right: TradeRecord): number =>
  compareTradeRecords(right, left);

/**
 * The records as the store holds them. Reading them through Immer's draft wraps every
 * record in a proxy, which takes longer than working the ledger out again.
 */
const getStoredRecords = (state: TradeRecordState): TradeRecord[] =>
  original(state.tradeRecords) as TradeRecord[];

export const tradeRecordSlice = createSlice({
  name: "tradeRecord",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAllTradeRecords.pending, (state) => {
        state.didLoadFail = false;
      })
      .addCase(fetchAllTradeRecords.fulfilled, (state, action) => {
        state.tradeRecords = [...action.payload].sort(compareNewestFirst);
        state.hasLoaded = true;
      })
      .addCase(fetchAllTradeRecords.rejected, (state) => {
        state.didLoadFail = true;
      })

      .addCase(createRecord.fulfilled, (state, action) => {
        state.tradeRecords = addItem(getStoredRecords(state), action.payload).sort(
          compareNewestFirst,
        );
      })

      .addCase(updateRecord.fulfilled, (state, action) => {
        state.tradeRecords = getStoredRecords(state)
          .map((record) => (record.id === action.payload.id ? action.payload : record))
          .sort(compareNewestFirst);
      })

      .addCase(deleteRecord.fulfilled, (state, action) => {
        state.tradeRecords = getStoredRecords(state).filter(
          (record) => record.id !== action.payload,
        );
      });
  },
});

/** Every trade record: the ones this device holds, with the changes since they were stored. */
async function syncTradeRecords(accountId: string): Promise<TradeRecord[]> {
  const sessionVersion = getDocumentSessionVersion();
  const cache = await LocalDatabase.prepareForAccount(accountId)
    .then(() => LocalDatabase.getTradeRecords())
    .catch((error: unknown): CachedTradeRecords => {
      if (error instanceof SessionChangedError) throw error;
      console.warn("Could not read cached trade records", error);
      return { tradeRecords: [], lastRevision: 0 };
    });
  assertCurrentSession(sessionVersion);

  const response: TradeRecordSyncResponse = await Api.sendRequest(
    cache.lastRevision > 0
      ? `trade-records?since_revision=${cache.lastRevision}`
      : "trade-records",
    "get",
  );
  assertCurrentSession(sessionVersion);
  await LocalDatabase.applyTradeRecordSyncResponse(response).catch((error: unknown) =>
    console.warn("Could not save cached trade records", error),
  );
  assertCurrentSession(sessionVersion);
  return applySyncResponse(cache.tradeRecords, response);
}

function applySyncResponse(
  tradeRecords: TradeRecord[],
  { updates, deletes, is_full_snapshot: isFullSnapshot }: TradeRecordSyncResponse,
): TradeRecord[] {
  if (isFullSnapshot) return updates;
  const idToRecord = new Map(tradeRecords.map((record) => [record.id, record]));
  for (const id of deletes) idToRecord.delete(id);
  for (const record of updates) idToRecord.set(record.id, record);
  return [...idToRecord.values()];
}

export default tradeRecordSlice.reducer;

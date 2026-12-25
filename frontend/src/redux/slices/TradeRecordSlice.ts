import { createAsyncThunk, createSelector, createSlice } from "@reduxjs/toolkit";

import LocalDatabase from "../../storage/localDatabase";
import type {
  CreateTradeRecordRequestBody,
  TradeRecord,
  TradeRecordSyncResponse,
  UpdateTradeRecordRequestBody,
} from "../../types";
import Api from "../../utils/api";
import { compareTradeRecords, makeAccountLedger } from "../../utils/ledger";
import { assertCurrentSession, getDocumentSessionVersion } from "../../utils/session";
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
  async (accountId: string): Promise<TradeRecord[]> => {
    const sessionVersion = getDocumentSessionVersion();
    const response = await requestTradeRecords(await getLastRevision(accountId));
    try {
      return await LocalDatabase.applyTradeRecordSyncResponse(response);
    } catch (error) {
      assertCurrentSession(sessionVersion);
      console.warn("Failed to sync the trade records on this device:", error);

      // The changes alone say nothing about the records this device holds (REC-R29.6).
      const { updates } = response.is_full_snapshot
        ? response
        : await requestTradeRecords(0);
      return updates;
    }
  },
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
        state.tradeRecords = [action.payload, ...state.tradeRecords].sort(
          compareNewestFirst,
        );
      })

      .addCase(updateRecord.fulfilled, (state, action) => {
        state.tradeRecords = state.tradeRecords
          .map((record) => (record.id === action.payload.id ? action.payload : record))
          .sort(compareNewestFirst);
      })

      .addCase(deleteRecord.fulfilled, (state, action) => {
        state.tradeRecords = state.tradeRecords.filter(
          (record) => record.id !== action.payload,
        );
      });
  },
});

/** The revision this device has the trade records up to, or 0 when it cannot be read. */
async function getLastRevision(accountId: string): Promise<number> {
  const sessionVersion = getDocumentSessionVersion();
  try {
    await LocalDatabase.prepareForAccount(accountId);
    return await LocalDatabase.getTradeRecordsLastRevision();
  } catch (error) {
    assertCurrentSession(sessionVersion);
    console.warn("Failed to read the trade records on this device:", error);
    return 0;
  }
}

/** Requests the changes after `sinceRevision`, or every record when it is 0. */
async function requestTradeRecords(
  sinceRevision: number,
): Promise<TradeRecordSyncResponse> {
  return await Api.sendRequest(
    sinceRevision > 0
      ? `trade-records?since_revision=${sinceRevision}`
      : "trade-records",
    "get",
  );
}

export default tradeRecordSlice.reducer;

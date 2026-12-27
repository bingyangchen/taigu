import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type { CashDividendRecord, CashDividendRecordRequestBody } from "../../types";
import Api from "../../utils/api";
import { readLatest } from "../../utils/latestRead";
import { addItem } from "../lists";

interface CashDividendRecordState {
  cashDividendRecords: CashDividendRecord[];
  sidTotalCashDividendMap: { [sid: string]: number };
  hasLoaded: boolean;

  /** Whether the last request for all the records failed. */
  didLoadFail: boolean;
}

const initialState: CashDividendRecordState = {
  cashDividendRecords: [],
  sidTotalCashDividendMap: {},
  hasLoaded: false,
  didLoadFail: false,
};

export const fetchAllCashDividendRecords = createAsyncThunk(
  "cashDividendRecord/fetchAllCashDividendRecords",
  async (): Promise<CashDividendRecord[]> =>
    await readLatest(
      ["cash-dividends"],
      async () => (await Api.sendRequest("cash-dividends", "get")).data,
    ),
);

export const createRecord = createAsyncThunk(
  "cashDividendRecord/createRecord",
  async (requestBody: CashDividendRecordRequestBody): Promise<CashDividendRecord> => {
    const response = await Api.sendRequest(
      "cash-dividends",
      "post",
      JSON.stringify(requestBody),
      { isUserAction: true },
    );
    return response;
  },
);

export const updateRecord = createAsyncThunk(
  "cashDividendRecord/updateRecord",
  async ({
    id,
    ...requestBody
  }: { id: number } & CashDividendRecordRequestBody): Promise<CashDividendRecord> => {
    const response = await Api.sendRequest(
      `cash-dividends/${id}`,
      "post",
      JSON.stringify(requestBody),
      { isUserAction: true },
    );
    return response;
  },
);

export const deleteRecord = createAsyncThunk(
  "cashDividendRecord/deleteRecord",
  async (id: number): Promise<number> => {
    await Api.sendRequest(`cash-dividends/${id}`, "delete", undefined, {
      isUserAction: true,
    });
    return id;
  },
);

// Dates are YYYY-MM-DD, so their text sorts by date.
const compareNewestFirst = (a: CashDividendRecord, b: CashDividendRecord): number =>
  b.deal_time.localeCompare(a.deal_time);

export const cashDividendRecordSlice = createSlice({
  name: "cashDividendRecord",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAllCashDividendRecords.pending, (state) => {
        state.didLoadFail = false;
      })
      .addCase(fetchAllCashDividendRecords.fulfilled, (state, action) => {
        state.cashDividendRecords = [...action.payload].sort(compareNewestFirst);
        state.sidTotalCashDividendMap = getSidTotalCashDividendMap(
          state.cashDividendRecords,
        );
        state.hasLoaded = true;
      })
      .addCase(fetchAllCashDividendRecords.rejected, (state) => {
        state.didLoadFail = true;
      })

      .addCase(createRecord.fulfilled, (state, action) => {
        state.cashDividendRecords = addItem(
          state.cashDividendRecords,
          action.payload,
        ).sort(compareNewestFirst);
        state.sidTotalCashDividendMap = getSidTotalCashDividendMap(
          state.cashDividendRecords,
        );
      })

      .addCase(updateRecord.fulfilled, (state, action) => {
        state.cashDividendRecords = state.cashDividendRecords
          .map((r) => {
            return r.id === action.payload.id ? action.payload : r;
          })
          .sort(compareNewestFirst);
        state.sidTotalCashDividendMap = getSidTotalCashDividendMap(
          state.cashDividendRecords,
        );
      })

      .addCase(deleteRecord.fulfilled, (state, action) => {
        state.cashDividendRecords = [...state.cashDividendRecords].filter(
          (r) => r.id !== action.payload,
        );
        state.sidTotalCashDividendMap = getSidTotalCashDividendMap(
          state.cashDividendRecords,
        );
      });
  },
});

const getSidTotalCashDividendMap = (
  cashDividendRecords: CashDividendRecord[],
): { [sid: string]: number } => {
  const result: { [sid: string]: number } = {};
  for (const record of cashDividendRecords) {
    const sid = record.sid;
    if (!(sid in result)) result[sid] = record.cash_dividend;
    else result[sid] += record.cash_dividend;
  }
  return result;
};

export default cashDividendRecordSlice.reducer;

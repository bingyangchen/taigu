import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import LocalDatabase from "../../storage/localDatabase";
import type {
  ComputedTradeRecordState,
  CreateTradeRecordRequestBody,
  TradeRecord,
  TradeRecordState,
  TradeRecordSyncResponse,
  UpdateTradeRecordRequestBody,
} from "../../types";
import Api from "../../utils/api";
import type { RootState } from "../store";

const initialState: TradeRecordState = {
  tradeRecords: [],
  sidTradeRecordsMap: {},
  sidHandlingFeeMap: {},
  sidGainMap: {},
  sidYearlyGainMap: {},
  sidCashInvestedMap: {},
  stockWarehouse: {},
  totalCashInvested: 0,
  grossHandlingFee: 0,
  cashInvestedChartData: [],
  tradeVolumeChartData: [],
  averageCashInvested: 0,
  hasLoaded: false,
  didLoadFail: false,
  isWaiting: false,
};

export const fetchAllTradeRecords = createAsyncThunk(
  "tradeRecord/fetchAllTradeRecords",
  async (accountId: string): Promise<ComputedTradeRecordState> => {
    await LocalDatabase.prepareForAccount(accountId);
    const cachedTradeRecords = await LocalDatabase.getTradeRecords();
    const lastRevision = await LocalDatabase.getTradeRecordsLastRevision();
    const endpoint =
      cachedTradeRecords.length > 0 || lastRevision > 0
        ? `trade-records?since_revision=${lastRevision}`
        : "trade-records";
    const response = (await Api.sendRequest(
      endpoint,
      "get",
    )) as TradeRecordSyncResponse;
    const tradeRecords = await LocalDatabase.applyTradeRecordSyncResponse(response);
    return await computeNewState(tradeRecords);
  },
);

export const createRecord = createAsyncThunk(
  "tradeRecord/createRecord",
  async (
    requestBody: CreateTradeRecordRequestBody,
    thunkAPI,
  ): Promise<ComputedTradeRecordState> => {
    const response = await Api.sendRequest(
      "trade-records",
      "post",
      JSON.stringify(requestBody),
    );
    await LocalDatabase.upsertTradeRecord(response);
    const rootState = thunkAPI.getState() as RootState;
    return await computeNewState([response, ...rootState.tradeRecord.tradeRecords]);
  },
);

export const updateRecord = createAsyncThunk(
  "tradeRecord/updateRecord",
  async (
    requestBody: UpdateTradeRecordRequestBody,
    thunkAPI,
  ): Promise<ComputedTradeRecordState> => {
    const response = await Api.sendRequest(
      `trade-records/${requestBody.id}`,
      "post",
      JSON.stringify(requestBody),
    );
    await LocalDatabase.upsertTradeRecord(response);
    const rootState = thunkAPI.getState() as RootState;
    return await computeNewState(
      rootState.tradeRecord.tradeRecords.map((r) =>
        r.id === response.id ? response : r,
      ),
    );
  },
);

export const deleteRecord = createAsyncThunk(
  "tradeRecord/deleteRecord",
  async (id: string | number, thunkAPI): Promise<ComputedTradeRecordState> => {
    await Api.sendRequest(`trade-records/${id}`, "delete");
    await LocalDatabase.deleteTradeRecord(id);
    const rootState = thunkAPI.getState() as RootState;
    return await computeNewState(
      [...rootState.tradeRecord.tradeRecords].filter((r) => r.id !== id),
    );
  },
);

// The store keeps only the trade records' fee total, and the net fee (FEE-R1) is
// computed on every read.
export const selectNetHandlingFee = (rootState: RootState): number => {
  const totalDiscount = rootState.handlingFeeDiscount.handlingFeeDiscountRecords.reduce(
    (sum, discount) => sum + discount.amount,
    0,
  );
  return rootState.tradeRecord.grossHandlingFee - totalDiscount;
};

export const tradeRecordSlice = createSlice({
  name: "tradeRecord",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAllTradeRecords.pending, (state) => {
        state.didLoadFail = false;
        state.isWaiting = true;
      })
      .addCase(fetchAllTradeRecords.fulfilled, (state, action) => {
        state.tradeRecords = action.payload.tradeRecords;
        state.sidTradeRecordsMap = action.payload.sidTradeRecordsMap;
        state.sidHandlingFeeMap = action.payload.sidHandlingFeeMap;
        state.sidGainMap = action.payload.sidGainMap;
        state.sidYearlyGainMap = action.payload.sidYearlyGainMap;
        state.stockWarehouse = action.payload.stockWarehouse;
        state.sidCashInvestedMap = action.payload.sidCashInvestedMap;
        state.totalCashInvested = action.payload.totalCashInvested;
        state.grossHandlingFee = action.payload.grossHandlingFee;
        state.cashInvestedChartData = action.payload.cashInvestedChartData;
        state.tradeVolumeChartData = action.payload.tradeVolumeChartData;
        state.averageCashInvested = action.payload.averageCashInvested;
        state.hasLoaded = true;
        state.isWaiting = false;
      })
      .addCase(fetchAllTradeRecords.rejected, (state) => {
        state.didLoadFail = true;
        state.isWaiting = false;
      })

      .addCase(createRecord.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(createRecord.fulfilled, (state, action) => {
        state.tradeRecords = action.payload.tradeRecords;
        state.sidTradeRecordsMap = action.payload.sidTradeRecordsMap;
        state.sidHandlingFeeMap = action.payload.sidHandlingFeeMap;
        state.sidGainMap = action.payload.sidGainMap;
        state.sidYearlyGainMap = action.payload.sidYearlyGainMap;
        state.stockWarehouse = action.payload.stockWarehouse;
        state.sidCashInvestedMap = action.payload.sidCashInvestedMap;
        state.totalCashInvested = action.payload.totalCashInvested;
        state.grossHandlingFee = action.payload.grossHandlingFee;
        state.cashInvestedChartData = action.payload.cashInvestedChartData;
        state.tradeVolumeChartData = action.payload.tradeVolumeChartData;
        state.averageCashInvested = action.payload.averageCashInvested;
        state.isWaiting = false;
      })
      .addCase(createRecord.rejected, (state) => {
        state.isWaiting = false;
      })

      .addCase(updateRecord.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(updateRecord.fulfilled, (state, action) => {
        state.tradeRecords = action.payload.tradeRecords;
        state.sidTradeRecordsMap = action.payload.sidTradeRecordsMap;
        state.sidHandlingFeeMap = action.payload.sidHandlingFeeMap;
        state.sidGainMap = action.payload.sidGainMap;
        state.sidYearlyGainMap = action.payload.sidYearlyGainMap;
        state.stockWarehouse = action.payload.stockWarehouse;
        state.sidCashInvestedMap = action.payload.sidCashInvestedMap;
        state.totalCashInvested = action.payload.totalCashInvested;
        state.grossHandlingFee = action.payload.grossHandlingFee;
        state.cashInvestedChartData = action.payload.cashInvestedChartData;
        state.tradeVolumeChartData = action.payload.tradeVolumeChartData;
        state.averageCashInvested = action.payload.averageCashInvested;
        state.isWaiting = false;
      })
      .addCase(updateRecord.rejected, (state) => {
        state.isWaiting = false;
      })

      .addCase(deleteRecord.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(deleteRecord.fulfilled, (state, action) => {
        state.tradeRecords = action.payload.tradeRecords;
        state.sidTradeRecordsMap = action.payload.sidTradeRecordsMap;
        state.sidHandlingFeeMap = action.payload.sidHandlingFeeMap;
        state.sidGainMap = action.payload.sidGainMap;
        state.sidYearlyGainMap = action.payload.sidYearlyGainMap;
        state.stockWarehouse = action.payload.stockWarehouse;
        state.sidCashInvestedMap = action.payload.sidCashInvestedMap;
        state.totalCashInvested = action.payload.totalCashInvested;
        state.grossHandlingFee = action.payload.grossHandlingFee;
        state.cashInvestedChartData = action.payload.cashInvestedChartData;
        state.tradeVolumeChartData = action.payload.tradeVolumeChartData;
        state.averageCashInvested = action.payload.averageCashInvested;
        state.isWaiting = false;
      })
      .addCase(deleteRecord.rejected, (state) => {
        state.isWaiting = false;
      });
  },
});

const computeNewState = async (
  tradeRecords: TradeRecord[],
): Promise<ComputedTradeRecordState> => {
  const worker = new Worker(
    new URL("../../workers/tradeRecordWorker.ts", import.meta.url),
    // The dev server serves the worker unbundled, so it must run as a module to import.
    { type: "module" },
  );
  worker.postMessage(tradeRecords);
  return await new Promise((resolve) => {
    worker.onmessage = (event) => {
      worker.terminate();
      resolve(event.data);
    };
  });
};

export default tradeRecordSlice.reducer;

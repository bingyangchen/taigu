import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type { TradePlan, TradePlanRequestBody } from "../../types";
import Api from "../../utils/api";
import { readLatest } from "../../utils/latestRead";
import { addItem } from "../lists";

interface TradePlanState {
  tradePlans: TradePlan[];
  hasLoaded: boolean;

  /** Whether the last request for all the plans failed. */
  didLoadFail: boolean;
}

const initialState: TradePlanState = {
  tradePlans: [],
  hasLoaded: false,
  didLoadFail: false,
};

export const fetchAllTradePlans = createAsyncThunk(
  "tradePlan/fetchAllTradePlans",
  async (): Promise<TradePlan[]> =>
    await readLatest(
      ["trade-plans"],
      async () => (await Api.sendRequest("trade-plans", "get")).data,
    ),
);

export const createPlan = createAsyncThunk(
  "tradePlan/createPlan",
  async (requestBody: TradePlanRequestBody): Promise<TradePlan> => {
    const response = await Api.sendRequest(
      "trade-plans",
      "post",
      JSON.stringify(requestBody),
      { isUserAction: true },
    );
    return response;
  },
);

export const updatePlan = createAsyncThunk(
  "tradePlan/updatePlan",
  async ({
    id,
    ...requestBody
  }: { id: number } & TradePlanRequestBody): Promise<TradePlan> => {
    const response = await Api.sendRequest(
      `trade-plans/${id}`,
      "post",
      JSON.stringify(requestBody),
      { isUserAction: true },
    );
    return response;
  },
);

export const deletePlan = createAsyncThunk(
  "tradePlan/deletePlan",
  async (id: number): Promise<number> => {
    await Api.sendRequest(`trade-plans/${id}`, "delete", undefined, {
      isUserAction: true,
    });
    return id;
  },
);

export const tradePlanSlice = createSlice({
  name: "tradePlan",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAllTradePlans.pending, (state) => {
        state.didLoadFail = false;
      })
      .addCase(fetchAllTradePlans.fulfilled, (state, action) => {
        state.tradePlans = action.payload;
        state.hasLoaded = true;
      })
      .addCase(fetchAllTradePlans.rejected, (state) => {
        state.didLoadFail = true;
      })

      .addCase(createPlan.fulfilled, (state, action) => {
        state.tradePlans = addItem(state.tradePlans, action.payload);
      })

      .addCase(updatePlan.fulfilled, (state, action) => {
        state.tradePlans = state.tradePlans.map((p) => {
          return p.id === action.payload.id ? action.payload : p;
        });
      })

      .addCase(deletePlan.fulfilled, (state, action) => {
        state.tradePlans = [...state.tradePlans].filter(
          (plan) => plan.id !== action.payload,
        );
      });
  },
});

export default tradePlanSlice.reducer;

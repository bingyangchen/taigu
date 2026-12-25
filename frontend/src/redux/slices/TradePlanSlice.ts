import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type {
  CreateTradePlanRequestBody,
  TradePlan,
  UpdateTradePlanRequestBody,
} from "../../types";
import Api from "../../utils/api";
import { addItem, readWholeList } from "../lists";
import type { RootState } from "../store";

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
  async (_: void, { getState }): Promise<TradePlan[]> =>
    await readWholeList(
      async () => (await Api.sendRequest("trade-plans", "get")).data,
      () => (getState() as RootState).tradePlan.tradePlans,
    ),
);

export const createPlan = createAsyncThunk(
  "tradePlan/createPlan",
  async (requestBody: CreateTradePlanRequestBody): Promise<TradePlan> => {
    const response = await Api.sendRequest(
      "trade-plans",
      "post",
      JSON.stringify(requestBody),
    );
    return response;
  },
);

export const updatePlan = createAsyncThunk(
  "tradePlan/updatePlan",
  async (requestBody: UpdateTradePlanRequestBody): Promise<TradePlan> => {
    const response = await Api.sendRequest(
      `trade-plans/${requestBody.id}`,
      "post",
      JSON.stringify(requestBody),
    );
    return response;
  },
);

export const deletePlan = createAsyncThunk(
  "tradePlan/deletePlan",
  async (id: string | number): Promise<string | number> => {
    await Api.sendRequest(`trade-plans/${id}`, "delete");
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

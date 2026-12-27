import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type { HandlingFeeDiscount, HandlingFeeDiscountRequestBody } from "../../types";
import Api from "../../utils/api";
import { readLatest } from "../../utils/latestRead";
import { addItem } from "../lists";

interface HandlingFeeDiscountState {
  handlingFeeDiscountRecords: HandlingFeeDiscount[];
  hasLoaded: boolean;

  /** Whether the last request for all the discounts failed. */
  didLoadFail: boolean;
}

const initialState: HandlingFeeDiscountState = {
  handlingFeeDiscountRecords: [],
  hasLoaded: false,
  didLoadFail: false,
};

export const fetchAllDiscounts = createAsyncThunk(
  "handlingFeeDiscount/fetchAllDiscounts",
  async (): Promise<HandlingFeeDiscount[]> =>
    await readLatest(
      ["handling-fee/discount"],
      async () => (await Api.sendRequest("handling-fee/discount", "get")).data,
    ),
);

export const createDiscount = createAsyncThunk(
  "handlingFeeDiscount/createDiscount",
  async (requestBody: HandlingFeeDiscountRequestBody): Promise<HandlingFeeDiscount> => {
    const response = await Api.sendRequest(
      "handling-fee/discount",
      "post",
      JSON.stringify(requestBody),
      { isUserAction: true },
    );
    return response;
  },
);

export const updateDiscount = createAsyncThunk(
  "handlingFeeDiscount/updateDiscount",
  async ({
    id,
    ...requestBody
  }: { id: number } & HandlingFeeDiscountRequestBody): Promise<HandlingFeeDiscount> => {
    const response = await Api.sendRequest(
      `handling-fee/discount/${id}`,
      "put",
      JSON.stringify(requestBody),
      { isUserAction: true },
    );
    return response;
  },
);

export const deleteDiscount = createAsyncThunk(
  "handlingFeeDiscount/deleteDiscount",
  async (id: number): Promise<number> => {
    await Api.sendRequest(`handling-fee/discount/${id}`, "delete", undefined, {
      isUserAction: true,
    });
    return id;
  },
);

export const handlingFeeDiscountSlice = createSlice({
  name: "handlingFeeDiscount",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchAllDiscounts.pending, (state) => {
        state.didLoadFail = false;
      })
      .addCase(fetchAllDiscounts.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = action.payload;
        state.hasLoaded = true;
      })
      .addCase(fetchAllDiscounts.rejected, (state) => {
        state.didLoadFail = true;
      })

      .addCase(createDiscount.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = addItem(
          state.handlingFeeDiscountRecords,
          action.payload,
        );
      })

      .addCase(updateDiscount.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = state.handlingFeeDiscountRecords.map((d) => {
          return d.id === action.payload.id ? action.payload : d;
        });
      })

      .addCase(deleteDiscount.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = [...state.handlingFeeDiscountRecords].filter(
          (discount) => discount.id !== action.payload,
        );
      });
  },
});

export default handlingFeeDiscountSlice.reducer;

import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type {
  CreateHandlingFeeDiscountRequestBody,
  HandlingFeeDiscount,
  UpdateHandlingFeeDiscountRequestBody,
} from "../../types";
import Api from "../../utils/api";

interface HandlingFeeDiscountState {
  handlingFeeDiscountRecords: HandlingFeeDiscount[];
  hasLoaded: boolean;

  /** Whether the last request for all the discounts failed. */
  didLoadFail: boolean;
  isWaiting: boolean;
}

const initialState: HandlingFeeDiscountState = {
  handlingFeeDiscountRecords: [],
  hasLoaded: false,
  didLoadFail: false,
  isWaiting: false,
};

export const fetchAllDiscounts = createAsyncThunk(
  "handlingFeeDiscount/fetchAllDiscounts",
  async (): Promise<HandlingFeeDiscount[]> => {
    const response = await Api.sendRequest("handling-fee/discount", "get");
    return response.data;
  },
);

export const createDiscount = createAsyncThunk(
  "handlingFeeDiscount/createDiscount",
  async (requestBody: CreateHandlingFeeDiscountRequestBody) => {
    const response = await Api.sendRequest(
      "handling-fee/discount",
      "post",
      JSON.stringify(requestBody),
    );
    return response;
  },
);

export const updateDiscount = createAsyncThunk(
  "handlingFeeDiscount/updateDiscount",
  async (requestBody: UpdateHandlingFeeDiscountRequestBody) => {
    const response = await Api.sendRequest(
      `handling-fee/discount/${requestBody.id}`,
      "put",
      JSON.stringify(requestBody),
    );
    return response;
  },
);

export const deleteDiscount = createAsyncThunk(
  "handlingFeeDiscount/deleteDiscount",
  async (id: string | number) => {
    await Api.sendRequest(`handling-fee/discount/${id}`, "delete");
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
        state.isWaiting = true;
      })
      .addCase(fetchAllDiscounts.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = action.payload;
        state.hasLoaded = true;
        state.isWaiting = false;
      })
      .addCase(fetchAllDiscounts.rejected, (state) => {
        state.didLoadFail = true;
        state.isWaiting = false;
      })

      .addCase(createDiscount.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(createDiscount.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = [
          action.payload,
          ...state.handlingFeeDiscountRecords,
        ];
        state.isWaiting = false;
      })
      .addCase(createDiscount.rejected, (state) => {
        state.isWaiting = false;
      })

      .addCase(updateDiscount.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(updateDiscount.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = state.handlingFeeDiscountRecords.map((d) => {
          return d.id === action.payload.id ? action.payload : d;
        });
        state.isWaiting = false;
      })
      .addCase(updateDiscount.rejected, (state) => {
        state.isWaiting = false;
      })

      .addCase(deleteDiscount.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(deleteDiscount.fulfilled, (state, action) => {
        state.handlingFeeDiscountRecords = [...state.handlingFeeDiscountRecords].filter(
          (discount) => discount.id !== action.payload,
        );
        state.isWaiting = false;
      })
      .addCase(deleteDiscount.rejected, (state) => {
        state.isWaiting = false;
      });
  },
});

export default handlingFeeDiscountSlice.reducer;

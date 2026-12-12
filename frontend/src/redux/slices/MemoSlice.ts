import type { PayloadAction } from "@reduxjs/toolkit";
import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type {
  CompanyInfo,
  UpdateOrCreateMemoRequestBody,
  UpdateOrCreateMemoResponse,
} from "../../types";
import Api from "../../utils/api";
import type { RootState } from "../store";

export type CompanyInfoRequestStatus = "loading" | "succeeded" | "failed";

interface MemoState {
  sidCompanyInfoMap: { [sid: string]: CompanyInfo };

  // The last company info request of each stock, so a page tells a company with no
  // data from one whose data has not arrived or failed to arrive (STOCK-R9).
  sidCompanyInfoStatusMap: { [sid: string]: CompanyInfoRequestStatus };
  favorites: string[];
  hasLoadedFavorites: boolean;

  /** Whether the last request for all the favorites failed. */
  didFavoritesLoadFail: boolean;
  isWaiting: boolean;
}

const initialState: MemoState = {
  sidCompanyInfoMap: {},
  sidCompanyInfoStatusMap: {},
  favorites: [],
  hasLoadedFavorites: false,
  didFavoritesLoadFail: false,
  isWaiting: false,
};

export const fetchCompanyInfo = createAsyncThunk(
  "memo/fetchCompanyInfo",
  async (sid: string): Promise<CompanyInfo | undefined> => {
    const response = await Api.sendRequest(
      `stock-memo/company-info?sids=${sid}`,
      "get",
    );
    return response[sid];
  },
);

export const updateOrCreateMemo = createAsyncThunk(
  "memo/updateOrCreateMemo",
  async (
    requestBody: UpdateOrCreateMemoRequestBody,
    { dispatch, getState },
  ): Promise<UpdateOrCreateMemoResponse> => {
    const response = await Api.sendRequest(
      `stock-memo/${requestBody.sid}`,
      "post",
      JSON.stringify(requestBody),
    );

    // The response has no material facts to make a whole company info from, so
    // company info that has not loaded is loaded again, with the saved note.
    if (!(getState() as RootState).memo.sidCompanyInfoMap[requestBody.sid]) {
      void dispatch(fetchCompanyInfo(requestBody.sid));
    }
    return response;
  },
);

export const fetchAllFavorites = createAsyncThunk(
  "memo/fetchAllFavorites",
  async (): Promise<string[]> => {
    const response = await Api.sendRequest("favorites", "get");
    return response.data;
  },
);

export const addToFavorites = createAsyncThunk(
  "memo/addToFavorite",
  async (sid: string): Promise<string> => {
    const response = await Api.sendRequest(
      `favorites/${sid}`,
      "post",
      JSON.stringify({}),
    );
    return response.sid;
  },
);

export const removeFromFavorites = createAsyncThunk(
  "memo/removeFromFavorites",
  async (sid: string): Promise<string> => {
    const response = await Api.sendRequest(`favorites/${sid}`, "delete");
    return response.sid;
  },
);

export const memoSlice = createSlice({
  name: "memo",
  initialState,
  reducers: {
    fakeAddToFavorites(state, action: PayloadAction<string>) {
      const sid = action.payload;
      if (!state.favorites.includes(sid)) state.favorites.push(sid);
    },
    fakeRemoveFromFavorites(state, action: PayloadAction<string>) {
      const sidToRemove = action.payload;
      const idx = state.favorites.findIndex((sid) => sid === sidToRemove);
      if (idx !== -1) state.favorites.splice(idx, 1);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCompanyInfo.pending, (state, action) => {
        state.sidCompanyInfoStatusMap[action.meta.arg] = "loading";
        state.isWaiting = true;
      })
      .addCase(fetchCompanyInfo.fulfilled, (state, action) => {
        const companyInfo = action.payload;
        if (companyInfo !== undefined) {
          state.sidCompanyInfoMap[companyInfo.sid] = companyInfo;
        }
        state.sidCompanyInfoStatusMap[action.meta.arg] = "succeeded";
        state.isWaiting = false;
      })
      .addCase(fetchCompanyInfo.rejected, (state, action) => {
        state.sidCompanyInfoStatusMap[action.meta.arg] = "failed";
        state.isWaiting = false;
      })

      .addCase(updateOrCreateMemo.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(updateOrCreateMemo.fulfilled, (state, action) => {
        const companyInfo = state.sidCompanyInfoMap[action.payload.sid];

        // The response leaves out the material facts, so it updates the loaded
        // company info instead of replacing it.
        if (companyInfo) Object.assign(companyInfo, action.payload);
        state.isWaiting = false;
      })
      .addCase(updateOrCreateMemo.rejected, (state) => {
        state.isWaiting = false;
      })

      .addCase(fetchAllFavorites.pending, (state) => {
        state.didFavoritesLoadFail = false;
        state.isWaiting = true;
      })
      .addCase(fetchAllFavorites.fulfilled, (state, action) => {
        state.favorites = [...action.payload];
        state.hasLoadedFavorites = true;
        state.isWaiting = false;
      })
      .addCase(fetchAllFavorites.rejected, (state) => {
        state.didFavoritesLoadFail = true;
        state.isWaiting = false;
      })

      .addCase(addToFavorites.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(addToFavorites.fulfilled, (state, action) => {
        const sid = action.payload;
        if (!state.favorites.includes(sid)) state.favorites.push(sid);
        state.isWaiting = false;
      })
      .addCase(addToFavorites.rejected, (state) => {
        state.isWaiting = false;
      })

      .addCase(removeFromFavorites.pending, (state) => {
        state.isWaiting = true;
      })
      .addCase(removeFromFavorites.fulfilled, (state, action) => {
        const sidToRemove = action.payload;
        const idx = state.favorites.findIndex((sid) => sid === sidToRemove);
        if (idx !== -1) state.favorites.splice(idx, 1);
        state.isWaiting = false;
      })
      .addCase(removeFromFavorites.rejected, (state) => {
        state.isWaiting = false;
      });
  },
});

export const { fakeAddToFavorites, fakeRemoveFromFavorites } = memoSlice.actions;
export default memoSlice.reducer;

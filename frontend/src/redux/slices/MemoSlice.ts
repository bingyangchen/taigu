import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";

import type {
  CompanyInfo,
  UpdateOrCreateMemoRequestBody,
  UpdateOrCreateMemoResponse,
} from "../../types";
import Api from "../../utils/api";
import { readLatest } from "../../utils/latestRead";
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
}

const initialState: MemoState = {
  sidCompanyInfoMap: {},
  sidCompanyInfoStatusMap: {},
  favorites: [],
  hasLoadedFavorites: false,
  didFavoritesLoadFail: false,
};

export const fetchCompanyInfo = createAsyncThunk(
  "memo/fetchCompanyInfo",
  async (sid: string): Promise<CompanyInfo | undefined> =>
    await readLatest(
      [`stock-memo/${sid}`],
      async () =>
        (await Api.sendRequest(`stock-memo/company-info?sids=${sid}`, "get"))[sid],
    ),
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
  async (): Promise<string[]> =>
    await readLatest(
      ["favorites"],
      async () => (await Api.sendRequest("favorites", "get")).data,
    ),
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
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchCompanyInfo.pending, (state, action) => {
        state.sidCompanyInfoStatusMap[action.meta.arg] = "loading";
      })
      .addCase(fetchCompanyInfo.fulfilled, (state, action) => {
        const companyInfo = action.payload;
        if (companyInfo !== undefined) {
          state.sidCompanyInfoMap[companyInfo.sid] = companyInfo;
        }
        state.sidCompanyInfoStatusMap[action.meta.arg] = "succeeded";
      })
      .addCase(fetchCompanyInfo.rejected, (state, action) => {
        state.sidCompanyInfoStatusMap[action.meta.arg] = "failed";
      })

      .addCase(updateOrCreateMemo.fulfilled, (state, action) => {
        const companyInfo = state.sidCompanyInfoMap[action.payload.sid];

        // The response leaves out the material facts, so it updates the loaded
        // company info instead of replacing it.
        if (companyInfo) Object.assign(companyInfo, action.payload);
      })

      .addCase(fetchAllFavorites.pending, (state) => {
        state.didFavoritesLoadFail = false;
      })
      .addCase(fetchAllFavorites.fulfilled, (state, action) => {
        state.favorites = [...action.payload];
        state.hasLoadedFavorites = true;
      })
      .addCase(fetchAllFavorites.rejected, (state) => {
        state.didFavoritesLoadFail = true;
      })

      // The heart changes at once, before the backend answers, and changes back when
      // the request fails (FAV-R2). The answer applies the change again, because a list
      // read from before the save may have replaced the favorites meanwhile.
      .addCase(addToFavorites.pending, (state, action) => {
        addFavorite(state, action.meta.arg);
      })
      .addCase(addToFavorites.fulfilled, (state, action) => {
        addFavorite(state, action.payload);
      })
      .addCase(addToFavorites.rejected, (state, action) => {
        removeFavorite(state, action.meta.arg);
      })

      .addCase(removeFromFavorites.pending, (state, action) => {
        removeFavorite(state, action.meta.arg);
      })
      .addCase(removeFromFavorites.fulfilled, (state, action) => {
        removeFavorite(state, action.payload);
      })
      .addCase(removeFromFavorites.rejected, (state, action) => {
        addFavorite(state, action.meta.arg);
      });
  },
});

export default memoSlice.reducer;

function addFavorite(state: MemoState, sid: string): void {
  if (!state.favorites.includes(sid)) state.favorites.push(sid);
}

function removeFavorite(state: MemoState, sid: string): void {
  state.favorites = state.favorites.filter((favorite) => favorite !== sid);
}

import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";

import type { MarketSortKey, MarketTab } from "../../types";

export type StockDetailChartMode = "intraday" | "1M" | "1Q" | "1Y";

interface MainPageState {
  headerTitle: string | null;
  scrollTop: number;
  /** Whether `scrollTop` comes from restoring a position rather than from scrolling. */
  isScrollTopRestored: boolean;
  dashboardDaysToShow: number;
  stockDetailChartMode: StockDetailChartMode;
  marketPageSubpageName: MarketTab;
  marketSortKey: MarketSortKey;
  marketSearchText: string;
}

const initialState: MainPageState = {
  headerTitle: null,
  scrollTop: 0,
  isScrollTopRestored: false,
  dashboardDaysToShow: 30,
  stockDetailChartMode: "intraday",
  marketPageSubpageName: "holding",
  marketSortKey: "marketValue",
  marketSearchText: "",
};

export const mainPageSlice = createSlice({
  name: "mainPage",
  initialState,
  reducers: {
    updateHeaderTitle(state, action: PayloadAction<string | null>) {
      state.headerTitle = action.payload;
    },
    updateScrollTop(
      state,
      action: PayloadAction<{ scrollTop: number; isScrollTopRestored: boolean }>,
    ) {
      state.scrollTop = action.payload.scrollTop;
      state.isScrollTopRestored = action.payload.isScrollTopRestored;
    },
    changeDashboardDaysToShow(state, action: PayloadAction<number>) {
      state.dashboardDaysToShow = action.payload;
    },
    changeStockDetailChartMode(state, action: PayloadAction<StockDetailChartMode>) {
      state.stockDetailChartMode = action.payload;
    },
    changeMarketPageSubpage(state, action: PayloadAction<MarketTab>) {
      state.marketPageSubpageName = action.payload;
    },
    changeMarketSortKey(state, action: PayloadAction<MarketSortKey>) {
      state.marketSortKey = action.payload;
    },
    changeMarketSearchText(state, action: PayloadAction<string>) {
      state.marketSearchText = action.payload;
    },
  },
});

export const {
  updateHeaderTitle,
  updateScrollTop,
  changeDashboardDaysToShow,
  changeStockDetailChartMode,
  changeMarketPageSubpage,
  changeMarketSortKey,
  changeMarketSearchText,
} = mainPageSlice.actions;
export default mainPageSlice.reducer;

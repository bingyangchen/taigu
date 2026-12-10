import type { PayloadAction } from "@reduxjs/toolkit";
import { createSlice } from "@reduxjs/toolkit";

import type { MarketSort, MarketTab } from "../../types";
import type { HistoryRange } from "../../utils/market";

export type StockDetailChartMode = "intraday" | HistoryRange;

interface MainPageState {
  headerTitle: string | null;

  // Published by Main for ScrollAwareFloatingControls: Main keeps scrollTop within
  // the scroll range, and isScrollTopRestored is true when Main restored the position
  // rather than the user scrolling to it.
  scrollTop: number;
  isScrollTopRestored: boolean;

  dashboardDaysToShow: number;
  stockDetailChartMode: StockDetailChartMode;
  marketPageSubpageName: MarketTab;

  // Each tab keeps its own sort (FAV-R5).
  marketTabToSort: Record<MarketTab, MarketSort>;
  marketSearchText: string;
}

const initialState: MainPageState = {
  headerTitle: null,
  scrollTop: 0,
  isScrollTopRestored: false,
  dashboardDaysToShow: 30,
  stockDetailChartMode: "intraday",
  marketPageSubpageName: "holding",
  marketTabToSort: {
    holding: { key: "marketValue", direction: "desc" },
    favorites: { key: "fluct", direction: "desc" },
  },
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
    changeMarketSort(
      state,
      action: PayloadAction<{ tab: MarketTab; sort: MarketSort }>,
    ) {
      state.marketTabToSort[action.payload.tab] = action.payload.sort;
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
  changeMarketSort,
  changeMarketSearchText,
} = mainPageSlice.actions;
export default mainPageSlice.reducer;

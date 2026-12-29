import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import type { StockDetailChartMode } from "../../../redux/slices/MainPageSlice";
import {
  fetchSingleStockHistoricalPrices,
  fetchSingleStockInfo,
  fetchSingleStockIntradayPrices,
} from "../../../redux/slices/StockInfoSlice";
import { getTodayDateString } from "../../../utils/date";
import { isDelisted } from "../../../utils/market";
import { useMarketRefresh } from "../../../utils/useMarketRefresh";

/**
 * Lasts for one stay on a stock's page (MKT-R12's 「一次停留」), so the caller must mount
 * again for another stock.
 */
export function useStockPrices(sid: string): {
  chartMode: StockDetailChartMode;
  didQuoteFail: boolean;
  refresh: () => void;
  fetchChartPrices: () => void;
} {
  const dispatch = useAppDispatch();
  const isStockDelisted = useAppSelector((rootState) =>
    isDelisted(rootState.stockInfo.sidStockInfoMap[sid]),
  );
  const chosenMode = useAppSelector(
    (rootState) => rootState.mainPage.stockDetailChartMode,
  );

  // Leaves the user's choice as it is, so the next stock that is not delisted shows it.
  const chartMode = isStockDelisted && chosenMode === "intraday" ? "1M" : chosenMode;
  const [didQuoteFail, setDidQuoteFail] = useState(false);

  // Not the store's request status: MKT-R12 fetches the closes again on every stay, and
  // on every new day of a stay.
  const closesFetchedOnRef = useRef<string | null>(null);

  const fetchQuote = useCallback(async (): Promise<void> => {
    const result = await dispatch(fetchSingleStockInfo(sid));
    setDidQuoteFail(fetchSingleStockInfo.rejected.match(result));
  }, [dispatch, sid]);

  const fetchChartPrices = useCallback(async (): Promise<void> => {
    if (chartMode === "intraday") {
      await dispatch(fetchSingleStockIntradayPrices(sid));
      return;
    }
    const today = getTodayDateString();
    if (closesFetchedOnRef.current === today) return;
    const result = await dispatch(fetchSingleStockHistoricalPrices(sid));
    if (fetchSingleStockHistoricalPrices.fulfilled.match(result)) {
      closesFetchedOnRef.current = today;
    }
  }, [dispatch, sid, chartMode]);

  const refresh = (): void => {
    void fetchQuote();
    void fetchChartPrices();
  };

  // Before the first paint, so the page never flashes a failure of an earlier stay or
  // an empty chart that is about to load.
  useLayoutEffect(() => void fetchQuote(), [fetchQuote]);
  useLayoutEffect(() => void fetchChartPrices(), [fetchChartPrices]);
  useMarketRefresh(refresh);

  return { chartMode, didQuoteFail, refresh, fetchChartPrices };
}

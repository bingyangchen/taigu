import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { useAppDispatch, useAppSelector } from "../../../redux/hooks";
import type { StockDetailChartMode } from "../../../redux/slices/MainPageSlice";
import {
  fetchSingleStockHistoricalPrices,
  fetchSingleStockInfo,
  fetchSingleStockIntradayPrices,
} from "../../../redux/slices/StockInfoSlice";
import { isDelisted } from "../../../utils/market";
import { useMarketRefresh } from "../../../utils/useMarketRefresh";

/**
 * Fetches a stock's quote and the prices its chart draws, and keeps them current, for
 * one stay on the stock's page (MKT-R12's 「一次停留」). The caller mounts again for
 * another stock.
 */
export function useStockPrices(sid: string): {
  /** The chart mode shown, which every fetch of the chart's prices follows. */
  chartMode: StockDetailChartMode;

  /** Whether the last quote that answered had failed (STOCK-R3). */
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

  // Not the store's request status: MKT-R12 fetches the closes again on every stay.
  const hasFetchedClosesRef = useRef(false);

  const fetchQuote = useCallback(async (): Promise<void> => {
    const result = await dispatch(fetchSingleStockInfo(sid));
    setDidQuoteFail(fetchSingleStockInfo.rejected.match(result));
  }, [dispatch, sid]);

  const fetchChartPrices = useCallback(async (): Promise<void> => {
    if (chartMode === "intraday") {
      await dispatch(fetchSingleStockIntradayPrices(sid));
      return;
    }
    if (hasFetchedClosesRef.current) return;
    const result = await dispatch(fetchSingleStockHistoricalPrices(sid));
    if (fetchSingleStockHistoricalPrices.fulfilled.match(result)) {
      hasFetchedClosesRef.current = true;
    }
  }, [dispatch, sid, chartMode]);

  const refresh = (): void => {
    void fetchQuote();
    void fetchChartPrices();
  };

  // Before the first paint, so the page never flashes a failure of an earlier stay or
  // an empty chart that is about to load. The chart's prices also follow a new mode.
  useLayoutEffect(() => void fetchQuote(), [fetchQuote]);
  useLayoutEffect(() => void fetchChartPrices(), [fetchChartPrices]);
  useMarketRefresh(refresh);

  return { chartMode, didQuoteFail, refresh, fetchChartPrices };
}

import { useEffect } from "react";

import { useAppSelector } from "../redux/hooks";
import { addNetworkRestoreListener } from "./network";
import { useLatestRef } from "./useLatestRef";

/**
 * Calls `refresh` every market refresh interval of the user's plan while the page is
 * open (MKT-R11, MKT-R12), and after the network is back, from when the interval starts
 * over (ACCT-R18). A page that loads its first data itself turns `isReady` on once that
 * data has arrived.
 */
export function useMarketRefresh(
  refresh: () => void,
  { isReady = true }: { isReady?: boolean } = {},
): void {
  const intervalMs = useAppSelector(
    (rootState) =>
      rootState.account.subscription.market_refresh_interval_seconds * 1000,
  );
  const latestRenderRef = useLatestRef({ refresh, intervalMs });
  useEffect(() => {
    if (!isReady) return;

    // The plan the page opened with, even if a later read of the account changes it.
    const { intervalMs: openingIntervalMs } = latestRenderRef.current;
    const runRefresh = (): void => latestRenderRef.current.refresh();
    let timer = setInterval(runRefresh, openingIntervalMs);
    const removeRestoreListener = addNetworkRestoreListener(() => {
      clearInterval(timer);
      runRefresh();
      timer = setInterval(runRefresh, openingIntervalMs);
    });
    return () => {
      clearInterval(timer);
      removeRestoreListener();
    };
  }, [isReady, latestRenderRef]);
}

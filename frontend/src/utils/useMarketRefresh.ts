import { useEffect } from "react";

import { useAppSelector } from "../redux/hooks";
import { addNetworkRestoreListener } from "./network";
import { useLatestRef } from "./useLatestRef";

/** Leaves the first fetch to the page: the interval starts when `isReady` turns on. */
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

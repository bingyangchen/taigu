import { useAppSelector } from "../../redux/hooks";
import { useIsInTradingSession } from "../../utils/tradingSession";

/** Whether MKT-R24's light is on for the TAIEX and OTC intraday quotes. */
export function useIsMarketIndexLive(): boolean {
  const date = useAppSelector((state) => state.stockInfo.marketIndexRealtimeDates.tse);
  const status = useAppSelector((state) => state.stockInfo.marketIndexRealtimeStatus);
  const isInTradingSession = useIsInTradingSession(date);

  // "loading" is a refresh after a successful one (after a failure it is "retrying"),
  // so the light stays on while it runs.
  return isInTradingSession && (status === "ready" || status === "loading");
}

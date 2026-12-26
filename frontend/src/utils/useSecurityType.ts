import { useEffect } from "react";

import { useAppDispatch, useAppSelector } from "../redux/hooks";
import { fetchSingleStockInfo } from "../redux/slices/StockInfoSlice";
import type { SecurityType } from "../types";

export type SecurityTypeState = {
  /** False while the frontend still waits for the stock's `current-stock-info`. */
  isResolved: boolean;

  /** `null` when unclassified, or when the frontend has not got the type (REC-R3). */
  securityType: SecurityType | null;
};

/**
 * Fetches the stock's `current-stock-info`, which carries its type, whenever `sid`
 * changes.
 */
export function useSecurityType(sid: string | undefined): SecurityTypeState {
  const dispatch = useAppDispatch();
  const info = useAppSelector((state) =>
    sid ? state.stockInfo.sidStockInfoMap[sid] : undefined,
  );
  const status = useAppSelector((state) =>
    sid ? state.stockInfo.sidStockInfoStatusMap[sid] : undefined,
  );

  useEffect(() => {
    if (sid) dispatch(fetchSingleStockInfo(sid));
  }, [dispatch, sid]);

  if (!sid) return { isResolved: true, securityType: null };
  if (info) return { isResolved: true, securityType: info.security_type };
  return { isResolved: status === "failed", securityType: null };
}

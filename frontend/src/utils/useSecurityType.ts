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
 * Asks the backend for the stock's `current-stock-info`, which carries its security
 * type (MKT-R23), whenever `sid` changes, and returns the type the editors try the fee
 * with.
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
  if (info?.security_type !== undefined) {
    return { isResolved: true, securityType: info.security_type };
  }

  // A stock without a price yet, a failed request, and a backend older than the field
  // all leave the type out; the trial takes the stock as unclassified then.
  return { isResolved: status === "ready" || status === "failed", securityType: null };
}

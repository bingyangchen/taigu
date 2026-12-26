import { useMemo } from "react";

import { useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  type FailedLoad,
  type LoadStatus,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import { selectAccountLedger } from "../../../redux/slices/TradeRecordSlice";

// STOCK-R6: the summary waits for both the trade records and the cash dividend records.
const RECORDS_DATA_KINDS: AccountDataKind[] = ["tradeRecords", "cashDividendRecords"];

/** How many trade and cash dividend records the user has for a stock, once loaded. */
export function useStockRecordCount(sid: string): {
  recordCount: number;
  status: LoadStatus;
  failure: FailedLoad | null;
} {
  const tradeRecords = useAppSelector(selectAccountLedger).sidTradeRecordsMap[sid];
  const cashDividendRecords = useAppSelector(
    (rootState) => rootState.cashDividend.cashDividendRecords,
  );
  const cashDividendRecordCount = useMemo(
    () => cashDividendRecords.filter((record) => record.sid === sid).length,
    [cashDividendRecords, sid],
  );
  return {
    recordCount: (tradeRecords?.length ?? 0) + cashDividendRecordCount,
    ...useLoadStatus(RECORDS_DATA_KINDS),
  };
}

import { useMemo } from "react";

import { useAppSelector } from "../../../redux/hooks";
import {
  type AccountDataKind,
  type FailedLoad,
  type LoadStatus,
  useLoadStatus,
} from "../../../redux/slices/LoadStatusSlice";
import { selectAccountLedger } from "../../../redux/slices/TradeRecordSlice";

const RECORDS_DATA_KINDS: AccountDataKind[] = ["tradeRecords", "cashDividendRecords"];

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

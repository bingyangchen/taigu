import type { CashDividendRecord, TradeRecord } from "../../../types";
import { calculateTradeAmount, getTradeSide } from "../../../utils/recordEditor";
import Util from "../../../utils/util";

export type DaySubtotal = {
  trade: { netSellAmount: number; handlingFee: number } | null;
  cashDividend: number | null;
};

export function calculateDaySubtotal(
  records: (TradeRecord | CashDividendRecord)[],
): DaySubtotal {
  const tradeRecords = records.filter(Util.isTradeRecord);
  const cashDividendRecords = records.filter(
    (record): record is CashDividendRecord => !Util.isTradeRecord(record),
  );
  return {
    trade:
      tradeRecords.length === 0
        ? null
        : {
            netSellAmount: tradeRecords.reduce((sum, record) => {
              const tradeAmount = calculateTradeAmount(
                record.deal_price,
                Math.abs(record.deal_quantity),
              );
              return getTradeSide(record) === "sell"
                ? sum + tradeAmount
                : sum - tradeAmount;
            }, 0),
            handlingFee: tradeRecords.reduce(
              (sum, record) => sum + record.handling_fee,
              0,
            ),
          },
    cashDividend:
      cashDividendRecords.length === 0
        ? null
        : cashDividendRecords.reduce((sum, record) => sum + record.cash_dividend, 0),
  };
}

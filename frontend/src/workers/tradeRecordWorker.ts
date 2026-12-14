import type { ComputedTradeRecordState, TradeRecord } from "../types";
import { getDateStringList, getTodayDateString } from "../utils/date";
import {
  calculateCashInvested,
  calculateShares,
  compareTradeRecords,
  makeStockLedger,
  type StockLedger,
} from "../utils/ledger";

self.onmessage = (e: MessageEvent<TradeRecord[]>): void => {
  const sortedRecords = [...e.data].sort(compareTradeRecords);
  const sidTradeRecordsMap: { [sid: string]: TradeRecord[] } = {};
  for (const record of sortedRecords) {
    (sidTradeRecordsMap[record.sid] ??= []).push(record);
  }

  const result: ComputedTradeRecordState = {
    tradeRecords: [...sortedRecords].reverse(),
    sidTradeRecordsMap,
    sidInventoryMap: {},
    sidSharesMap: {},
    sidCashInvestedMap: {},
    sidGainMap: {},
    sidYearlyGainMap: {},
    totalCashInvested: 0,
    grossHandlingFee: sortedRecords.reduce(
      (sum, record) => sum + record.handling_fee,
      0,
    ),
    cashInvestedChartData: [],
  };
  const ledgers: StockLedger[] = [];
  for (const [sid, tradeRecords] of Object.entries(sidTradeRecordsMap)) {
    const ledger = makeStockLedger(tradeRecords);
    ledgers.push(ledger);
    // A stock with lots is a holding (HOLD-R1): a buy covers uncovered sells before it
    // adds lots, so a ledger never has both, and it has lots exactly when its share
    // count is above 0.
    if (ledger.lots.length > 0) result.sidInventoryMap[sid] = ledger.lots;
    result.sidSharesMap[sid] = calculateShares(ledger);
    result.sidCashInvestedMap[sid] = calculateCashInvested(ledger.lots);
    result.sidGainMap[sid] = Object.values(ledger.yearToGain).reduce(
      (sum, gain) => sum + gain,
      0,
    );
    result.sidYearlyGainMap[sid] = ledger.yearToGain;
    result.totalCashInvested += result.sidCashInvestedMap[sid];
  }
  if (sortedRecords.length > 0) {
    result.cashInvestedChartData = makeCashInvestedChartData(
      ledgers,
      sortedRecords[0].deal_time,
    );
  }

  self.postMessage(result);
};

/** The cash invested at the end of each day from `firstDate` to today (PERF-R3). */
function makeCashInvestedChartData(
  ledgers: StockLedger[],
  firstDate: string,
): [string, number][] {
  const dateToChange = new Map<string, number>();
  for (const ledger of ledgers) {
    let previousCashInvested = 0;
    for (const [date, cashInvested] of ledger.cashInvestedByDealDate) {
      dateToChange.set(
        date,
        (dateToChange.get(date) ?? 0) + cashInvested - previousCashInvested,
      );
      previousCashInvested = cashInvested;
    }
  }
  let cashInvested = 0;
  return getDateStringList(firstDate, getTodayDateString()).map((date) => {
    cashInvested += dateToChange.get(date) ?? 0;
    return [date, Math.round(cashInvested)];
  });
}

export {};

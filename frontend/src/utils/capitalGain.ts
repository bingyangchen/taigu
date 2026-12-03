import type { SidYearlyGainMap, TradeRecord } from "../types";
import { getDealYear } from "./dealYear";

/**
 * Each stock's capital gain, in total and by year. A trade that closes open shares
 * counts the gain in the year of its own deal date (PERF-R18), so every year adds up to
 * the total.
 */
export const getSidGains = (sidTradeRecordsMap: {
  [sid: string]: TradeRecord[];
}): { sidGainMap: { [sid: string]: number }; sidYearlyGainMap: SidYearlyGainMap } => {
  const sidGainMap: { [sid: string]: number } = {};
  const sidYearlyGainMap: SidYearlyGainMap = {};
  for (const [sid, tradeRecords] of Object.entries(sidTradeRecordsMap)) {
    // `queue` holds the open trades oldest first, all buys (positive `q`) or all
    // sells (negative `q`), never both.
    const queue: { q: number; p: number }[] = [];
    const yearlyGain: { [year: string]: number } = {};
    sidGainMap[sid] = 0;
    sidYearlyGainMap[sid] = yearlyGain;

    for (const { deal_quantity, deal_price: p, deal_time } of tradeRecords) {
      const year = getDealYear(deal_time);
      const addGain = (gain: number): void => {
        sidGainMap[sid] += gain;
        yearlyGain[year] = (yearlyGain[year] ?? 0) + gain;
      };
      let q = deal_quantity;
      if (queue.length === 0 || queue[queue.length - 1].q * q > 0) {
        queue.push({ q, p });
      } else {
        while (queue.length > 0 && q !== 0) {
          // The incoming trade closes only part of the oldest open trade.
          if ((queue[0].q + q) * queue[0].q > 0) {
            queue[0].q += q;
            addGain((p - queue[0].p) * -q);
            q = 0;
          } else {
            q += queue[0].q;
            addGain((p - queue[0].p) * queue[0].q);
            queue.shift();
          }
        }
      }
    }
  }
  return { sidGainMap, sidYearlyGainMap };
};

import type {
  CashDividendRecord,
  EarningKind,
  SidYearlyGainMap,
  TradeRecord,
} from "../../../types";
import { roundAmount } from "../../../utils/amount";
import { getYear } from "../../../utils/date";

export interface EarningSource {
  sidGainMap: { [sid: string]: number };
  sidYearlyGainMap: SidYearlyGainMap;
  tradeRecords: TradeRecord[];
  cashDividendRecords: CashDividendRecord[];
}

/** One stock's or one year's unrounded amounts. */
export interface EarningAmounts {
  gain: number;
  cashDividend: number;
}

export interface WaterfallRow {
  sid: string;
  amount: number;
}

export interface YearBar extends EarningAmounts {
  year: string;
  amount: number;
}

/** Whether the user has a sell or a cash dividend, the records PERF-R17 looks for. */
export function hasEarningRecords(source: EarningSource): boolean {
  return (
    source.cashDividendRecords.length > 0 ||
    source.tradeRecords.some((record) => record.deal_quantity < 0)
  );
}

/** Whether `year` (or every year, when null) has a record of the kind's sells or dividends. */
export function hasRecordsOfKind(
  source: EarningSource,
  year: string | null,
  kind: EarningKind,
): boolean {
  const inScope = (dealTime: string): boolean =>
    year === null || getYear(dealTime) === year;
  const hasSell = source.tradeRecords.some(
    (record) => record.deal_quantity < 0 && inScope(record.deal_time),
  );
  const hasDividend = source.cashDividendRecords.some((record) =>
    inScope(record.deal_time),
  );
  if (kind === "gain") return hasSell;
  if (kind === "cashDividend") return hasDividend;
  return hasSell || hasDividend;
}

/** The stocks that have a nonzero amount in any year, whose names the waterfall needs. */
export function getSidsWithEarning(source: EarningSource): string[] {
  const sids = new Set<string>();
  for (const [sid, yearlyGain] of Object.entries(source.sidYearlyGainMap)) {
    if (Object.values(yearlyGain).some((gain) => gain !== 0)) sids.add(sid);
  }
  for (const record of source.cashDividendRecords) {
    if (record.cash_dividend !== 0) sids.add(record.sid);
  }
  return [...sids].sort();
}

/**
 * The years of the yearly chart (PERF-R19): from the earliest sell or cash dividend to
 * this year, or none when the earliest is not before this year.
 */
export function getChartYears(source: EarningSource, thisYear: number): string[] {
  let firstYear = Infinity;
  const consider = (dealTime: string): void => {
    firstYear = Math.min(firstYear, Number(getYear(dealTime)));
  };
  for (const record of source.tradeRecords) {
    if (record.deal_quantity < 0) consider(record.deal_time);
  }
  for (const record of source.cashDividendRecords) consider(record.deal_time);
  if (firstYear >= thisYear) return [];
  return Array.from({ length: thisYear - firstYear + 1 }, (_, index) =>
    String(firstYear + index),
  );
}

const gainIn = (source: EarningSource, sid: string, year: string | null): number =>
  year === null ? source.sidGainMap[sid] : (source.sidYearlyGainMap[sid]?.[year] ?? 0);

const dividendsIn = (
  source: EarningSource,
  year: string | null,
): CashDividendRecord[] =>
  year === null
    ? source.cashDividendRecords
    : source.cashDividendRecords.filter((record) => getYear(record.deal_time) === year);

/** Each stock's amounts within `year`, or within every year when `year` is null. */
export function getSidAmounts(
  source: EarningSource,
  year: string | null,
): Map<string, EarningAmounts> {
  const result = new Map<string, EarningAmounts>();
  const amountsOf = (sid: string): EarningAmounts => {
    let amounts = result.get(sid);
    if (!amounts) {
      amounts = { gain: 0, cashDividend: 0 };
      result.set(sid, amounts);
    }
    return amounts;
  };
  for (const sid of Object.keys(source.sidGainMap)) {
    amountsOf(sid).gain = gainIn(source, sid, year);
  }
  for (const record of dividendsIn(source, year)) {
    amountsOf(record.sid).cashDividend += record.cash_dividend;
  }
  return result;
}

export function pickAmount(amounts: EarningAmounts, kind: EarningKind): number {
  if (kind === "gain") return amounts.gain;
  if (kind === "cashDividend") return amounts.cashDividend;
  return amounts.gain + amounts.cashDividend;
}

/**
 * The unrounded amounts behind the total of PERF-R21. Across every year it adds the
 * stocks' capital gains and the dividend records in the same order as the dashboard's
 * 實現損益, so the two round to the same amount.
 */
export function getSummary(source: EarningSource, year: string | null): EarningAmounts {
  const gain = Object.keys(source.sidGainMap).reduce(
    (sum, sid) => sum + gainIn(source, sid, year),
    0,
  );
  const cashDividend = dividendsIn(source, year).reduce(
    (sum, record) => sum + record.cash_dividend,
    0,
  );
  return { gain, cashDividend };
}

/**
 * The rows of the waterfall (PERF-R15): stocks whose rounded amount is not 0, gains
 * from largest to smallest, then losses from largest to smallest. Its total row is the
 * summary's amount of the same kind, which adds the unrounded amounts before rounding.
 */
export function getWaterfallRows(
  sidAmounts: Map<string, EarningAmounts>,
  kind: EarningKind,
): WaterfallRow[] {
  const rows: WaterfallRow[] = [];
  for (const [sid, amounts] of sidAmounts) {
    const amount = roundAmount(pickAmount(amounts, kind));
    if (amount !== 0) rows.push({ sid, amount });
  }
  const gains = rows
    .filter((row) => row.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const losses = rows
    .filter((row) => row.amount < 0)
    .sort((a, b) => a.amount - b.amount);
  return [...gains, ...losses];
}

/** Each year's amounts for the yearly chart, only of the selected kind. */
export function getYearBars(
  source: EarningSource,
  years: string[],
  kind: EarningKind,
): YearBar[] {
  return years.map((year) => {
    const summary = getSummary(source, year);
    const gain = kind === "cashDividend" ? 0 : summary.gain;
    const cashDividend = kind === "gain" ? 0 : summary.cashDividend;
    return { year, gain, cashDividend, amount: roundAmount(gain + cashDividend) };
  });
}

/**
 * ECharts' tick step for `splitNumber: 3`, as on the dashboard's line chart, but at
 * least $1, since the amounts are whole dollars.
 */
function getAxisStep(range: number): number {
  const raw = Math.max(range / 3, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  const multiplier =
    fraction < 1.5 ? 1 : fraction < 2.5 ? 2 : fraction < 4 ? 3 : fraction < 7 ? 5 : 10;
  return multiplier * power;
}

/**
 * The yearly chart's scale: gains and dividends stack up from 0, losses down, and both
 * ends round out to the next tick.
 */
export function getYearAxis(bars: YearBar[]): {
  top: number;
  bottom: number;
  ticks: number[];
} {
  const stacks = bars.map(getStacks);
  const rawTop = Math.max(0, ...stacks.map((stack) => stack.up));
  const rawBottom = Math.max(0, ...stacks.map((stack) => stack.down));
  const step = getAxisStep(rawTop + rawBottom || 1);
  const top = Math.ceil(rawTop / step) * step;
  const bottom = Math.ceil(rawBottom / step) * step;
  return { top, bottom: -bottom, ticks: getTicks(-bottom, top, step) };
}

/** How far a year's bars reach above and below 0. */
export function getStacks(bar: EarningAmounts): { up: number; down: number } {
  const parts = [bar.gain, bar.cashDividend];
  return {
    up: parts.filter((part) => part > 0).reduce((sum, part) => sum + part, 0),
    down: -parts.filter((part) => part < 0).reduce((sum, part) => sum + part, 0),
  };
}

/**
 * Every tick from `from` to `to`, each counted from `from` rather than added to the
 * previous one, so a step of 2.5 does not pile up rounding errors.
 */
function getTicks(from: number, to: number, step: number): number[] {
  const count = Math.round((to - from) / step);
  return Array.from({ length: count + 1 }, (_, index) => from + index * step);
}

/**
 * The waterfall's scale: 0, every running total, and the total row, rounded out to about
 * five ticks. The total row can lie past the last running total, because it also counts
 * the stocks whose amount rounds to $0 (PERF-R15.5).
 */
export function getWaterfallAxis(values: number[]): {
  min: number;
  max: number;
  ticks: number[];
} {
  const low = values.reduce((result, value) => Math.min(result, value), 0);
  const high = values.reduce((result, value) => Math.max(result, value), 0);
  // At least $1 a step, since the amounts are whole dollars.
  const raw = Math.max((high - low) / 5, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10]
      .map((multiplier) => multiplier * power)
      .filter(Number.isInteger)
      .find((candidate) => candidate >= raw) ?? raw;
  const min = Math.floor(low / step) * step;
  const max = Math.ceil(high / step) * step;
  return { min, max, ticks: getTicks(min, max, step) };
}

/** The waterfall's tick label: whole 萬 from 10,000 up, as in 5 萬 or -2.5 萬. */
export function formatWaterfallTick(value: number): string {
  return Math.abs(value) >= 10_000
    ? `${(value / 10_000).toLocaleString("zh-TW")} 萬`
    : value.toLocaleString("zh-TW");
}

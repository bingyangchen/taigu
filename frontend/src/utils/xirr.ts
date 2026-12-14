import type { CashDividendRecord, HandlingFeeDiscount, TradeRecord } from "../types";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DAYS_PER_YEAR = 365;
const CENTS_PER_DOLLAR = 100;

// PERF-R9: the range the screen shows. A rate beyond it shows as the nearer bound.
const MIN_SHOWN_RATE = -0.99;
const MAX_SHOWN_RATE = 10;

/**
 * A sum of terms within this share of the terms' total size is zero to the search:
 * rounding in adding up the terms leaves an error about this large.
 */
const RELATIVE_ROUNDING_ERROR = 1e-12;

/**
 * A guard against a search that never ends. Near a simple root the steps close in on
 * it about as fast as Newton's method, so a search ends long before this.
 */
const MAX_SEARCH_STEPS = 10_000;

/** One amount of a sum `amount * e^(-v * exponent)` of a variable `v`. */
interface Term {
  amount: number;
  exponent: number;
}

/**
 * The annualized return of the records and today's market value of the holdings they
 * leave (PERF-R5), or null where it cannot be computed (PERF-R10). `marketValue` is
 * null while one of those holdings has no price.
 */
export function calculateXirr(
  tradeRecords: TradeRecord[],
  handlingFeeDiscounts: HandlingFeeDiscount[],
  cashDividendRecords: CashDividendRecord[],
  marketValue: number | null,
): number | null {
  if (marketValue === null) return null;

  const dayToAmount = new Map<number, number>();
  const addCashFlow = (dateMs: number, amount: number): void => {
    const day = Math.round(dateMs / MS_PER_DAY);
    dayToAmount.set(day, (dayToAmount.get(day) ?? 0) + amount);
  };
  for (const record of tradeRecords) {
    addCashFlow(
      Date.parse(record.deal_time),
      -record.deal_price * record.deal_quantity - record.handling_fee,
    );
  }
  for (const discount of handlingFeeDiscounts) {
    addCashFlow(Date.parse(discount.date), discount.amount);
  }
  for (const record of cashDividendRecords) {
    addCashFlow(Date.parse(record.deal_time), record.cash_dividend);
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  addCashFlow(today.getTime(), marketValue);

  // A day whose cash flows cancel out can add up to a tiny amount, such as 7.3e-12
  // for 33.3 × 100 + 33.3 × 900 − 33.3 × 1,000, so the check rounds it to cents
  // (docs/plans/archive/0022-annualized-return-fixes.md).
  const cashFlows = [...dayToAmount]
    .filter(([, amount]) => Math.round(amount * CENTS_PER_DOLLAR) !== 0)
    .sort(([leftDay], [rightDay]) => leftDay - rightDay)
    .map(([day, amount]) => ({ day, amount }));
  if (cashFlows.length < 2 || cashFlows[0].amount > 0) return null;

  // With x = ln(1 + rate), the discounted total is Σ amount × e^(−x × years). Each
  // search below runs over a sum whose terms shrink as its variable grows, so a bound
  // on the terms at a point bounds them on the whole way ahead.
  const firstDay = cashFlows[0].day;
  const lastDay = cashFlows[cashFlows.length - 1].day;

  // A root above the upper bound, which the screen shows as the bound. Over x, the
  // terms shrink toward the first day's amount.
  const termsOverRate = cashFlows.map(({ day, amount }) => ({
    amount,
    exponent: (day - firstDay) / DAYS_PER_YEAR,
  }));
  if (findFirstRoot(termsOverRate, Math.log1p(MAX_SHOWN_RATE)) !== null) {
    return MAX_SHOWN_RATE;
  }

  // Otherwise the largest root is the first one below the upper bound. Over −x, after
  // multiplying the total by e^(x × the last day's years), which keeps its roots, the
  // terms shrink toward the last day's amount. This form also keeps the terms within
  // floating-point range as the rate nears −100%
  // (docs/plans/archive/0022-annualized-return-fixes.md).
  const termsOverNegativeRate = cashFlows.map(({ day, amount }) => ({
    amount,
    exponent: (lastDay - day) / DAYS_PER_YEAR,
  }));
  const root = findFirstRoot(termsOverNegativeRate, -Math.log1p(MAX_SHOWN_RATE));
  if (root === null) return null;
  return Math.max(Math.expm1(-root), MIN_SHOWN_RATE);
}

/**
 * The smallest `v` from `start` on where Σ amount × e^(−v × exponent) is zero, or null
 * where it never is. Every exponent is at least 0 and exactly one is 0.
 *
 * Each step goes as far as the second-order Taylor bound proves the sum keeps its sign,
 * so no root is skipped, and the search approaches the first root from one side. The
 * search ends with no root once the term whose exponent is 0 outweighs the others,
 * which only shrink further.
 */
function findFirstRoot(terms: Term[], start: number): number | null {
  const constantAmount = Math.abs(
    terms.find((term) => term.exponent === 0)?.amount ?? 0,
  );
  let v = start;
  for (let step = 0; step < MAX_SEARCH_STEPS; step++) {
    let sum = 0;
    let slope = 0;
    let curvatureBound = 0;
    let size = 0;
    for (const { amount, exponent } of terms) {
      const value = amount * Math.exp(-v * exponent);
      sum += value;
      slope -= exponent * value;
      curvatureBound += Math.abs(value) * exponent * exponent;
      size += Math.abs(value);
    }
    if (Math.abs(sum) <= RELATIVE_ROUNDING_ERROR * size) return v;
    if (size - constantAmount < constantAmount) return null;

    // Over a step s, the sum keeps its sign while
    // (curvatureBound / 2) × s² − sign(sum) × slope × s stays below |sum|. The step is
    // that quadratic's positive root, written so that it never subtracts two close
    // numbers.
    const signedSlope = Math.sign(sum) * slope;
    const squareRoot = Math.sqrt(slope * slope + 2 * curvatureBound * Math.abs(sum));
    const safeStep =
      signedSlope >= 0
        ? (signedSlope + squareRoot) / curvatureBound
        : (2 * Math.abs(sum)) / (squareRoot - signedSlope);
    if (v + safeStep === v) return v;
    v += safeStep;
  }
  // Steps this short mean the sum stays next to zero here, and no root lies before v.
  return v;
}

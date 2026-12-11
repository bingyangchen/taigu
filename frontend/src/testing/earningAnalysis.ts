import { screen } from "@testing-library/react";

import type { CashDividendRecord, TradeRecord } from "../types";

/** PERF-R18.1's records: one stock sold over two years, with a dividend in each. */
export function makePerfR18_1Records(): {
  trades: TradeRecord[];
  dividends: CashDividendRecord[];
} {
  const trade = (
    id: number,
    date: string,
    quantity: number,
    price: number,
  ): TradeRecord => ({
    id,
    deal_time: date,
    sid: "2330",
    company_name: "台積電",
    deal_price: price,
    deal_quantity: quantity,
    handling_fee: 0,
  });
  const dividend = (id: number, date: string, amount: number): CashDividendRecord => ({
    id,
    deal_time: date,
    sid: "2330",
    company_name: "台積電",
    cash_dividend: amount,
  });
  return {
    trades: [
      trade(1, "2024-03-01", 1000, 100),
      trade(2, "2025-06-02", -400, 120),
      trade(3, "2026-02-02", -600, 90),
    ],
    dividends: [dividend(1, "2025-07-10", 1000), dividend(2, "2026-01-01", 500)],
  };
}

/** The year that a column of the earning analysis page's chart names, such as 2025. */
export const getColumnYear = (column: HTMLElement): string =>
  /^(\d{4}) 年/.exec(column.getAttribute("aria-label") ?? "")?.[1] ?? "";

/** The years the earning analysis page's chart has selected, as their columns name them. */
export const getPressedYears = (): string[] =>
  screen
    .queryAllByRole("button", { name: /^\d{4} 年/, pressed: true })
    .map(getColumnYear);

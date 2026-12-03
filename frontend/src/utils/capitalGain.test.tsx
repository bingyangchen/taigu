import { expect, test } from "vitest";

import { switchToTimeZoneWestOfUtc } from "../testing/timeZone";
import type { TradeRecord } from "../types";
import { getSidGains } from "./capitalGain";

function trade(date: string, quantity: number, price: number): TradeRecord {
  return {
    id: 0,
    deal_time: date,
    sid: "2330",
    company_name: "台積電",
    deal_price: price,
    deal_quantity: quantity,
    handling_fee: 0,
  };
}

test("every year's gains add up to the stock's capital gain", () => {
  switchToTimeZoneWestOfUtc();
  const { sidGainMap, sidYearlyGainMap } = getSidGains({
    "2330": [
      trade("2024-03-01", 1000, 100),
      trade("2025-06-02", -400, 120),
      trade("2026-01-01", -600, 90),
    ],
  });

  expect(sidYearlyGainMap["2330"]).toEqual({ "2025": 8000, "2026": -6000 });
  expect(sidGainMap["2330"]).toBe(2000);
});

test("shares sold before they were bought count in the year of the buy that covers them", () => {
  const { sidYearlyGainMap } = getSidGains({
    "2330": [trade("2025-12-30", -1000, 120), trade("2026-01-05", 1000, 100)],
  });

  expect(sidYearlyGainMap["2330"]).toEqual({ "2026": 20000 });
});

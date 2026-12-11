import { screen, within } from "@testing-library/react";
import type { BarSeriesOption, TooltipComponentOption } from "echarts";
import { expect, test } from "vitest";

import { COLORS } from "../../../styles/tokens";
import { EMPTY_SUBSCRIPTIONS, openAdmin } from "../../../testing/admin";
import { getChartOption } from "../../../testing/chart";
import type { SubscriptionsResponse } from "../../../types";

async function openSubscriptions(
  overrides: Partial<SubscriptionsResponse>,
): Promise<void> {
  openAdmin("/admin/subscriptions", {
    subscriptions: { body: { ...EMPTY_SUBSCRIPTIONS, ...overrides } },
  });
  // The section headings show while loading too; this caption shows once loaded.
  await screen.findByText(/^白名單上的使用者/);
}

/** The trial conversion table's rows, each as the text of its cells. */
function getRows(): string[][] {
  return within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent ?? ""),
    );
}

test("[ADMIN-R9.7] shows when each month settles", async () => {
  await openSubscriptions({
    trial_conversions: [
      {
        month: "2026-12",
        trials: 4,
        paid: 0,
        conversion_rate: "0.0",
        status: "in_progress",
        settles_on: "2027-03-02",
      },
      {
        month: "2026-11",
        trials: 0,
        paid: 0,
        conversion_rate: null,
        status: null,
        settles_on: null,
      },
      {
        month: "2026-10",
        trials: 76,
        paid: 9,
        conversion_rate: "11.8",
        status: "in_progress",
        settles_on: "2026-12-31",
      },
      {
        month: "2026-09",
        trials: 16,
        paid: 1,
        conversion_rate: "6.3",
        status: "settled",
        settles_on: null,
      },
    ],
  });

  expect(getRows()).toEqual([
    ["2026/12", "4 人", "0 人", "0.0%", "進行中3/2 結算"],
    ["2026/11", "0 人", "0 人", "–", "–"],
    ["2026/10", "76 人", "9 人", "11.8%", "進行中12/31 結算"],
    ["2026/09", "16 人", "1 人", "6.3%", "已結算"],
  ]);
});

test("[ADMIN-R9.12] shows a month without trials as dashes", async () => {
  await openSubscriptions({
    trial_conversions: [
      {
        month: "2026-09",
        trials: 2,
        paid: 0,
        conversion_rate: "0.0",
        status: "settled",
        settles_on: null,
      },
      {
        month: "2026-08",
        trials: 0,
        paid: 0,
        conversion_rate: null,
        status: null,
        settles_on: null,
      },
      {
        month: "2026-07",
        trials: 3,
        paid: 1,
        conversion_rate: "33.3",
        status: "settled",
        settles_on: null,
      },
    ],
  });

  expect(getRows()[1]).toEqual(["2026/08", "0 人", "0 人", "–", "–"]);
});

test("[ADMIN-R11.2] draws a month without payments as 0 and this month as in progress", async () => {
  await openSubscriptions({
    monthly_payments: [
      { month: "2026-09", count: 1, amount: 65 },
      { month: "2026-10", count: 0, amount: 0 },
      { month: "2026-11", count: 4, amount: 895 },
      { month: "2026-12", count: 2, amount: 130 },
    ],
  });

  const option = getChartOption();
  expect((option.xAxis as { data: string[] }).data).toEqual([
    "26/09",
    "26/10",
    "26/11",
    "26/12",
  ]);
  const bars = (option.series as BarSeriesOption[])[0].data as {
    value: number;
    itemStyle: { color: string };
  }[];
  expect(bars.map((bar) => bar.value)).toEqual([65, 0, 895, 130]);
  expect(bars.map((bar) => bar.itemStyle.color)).toEqual([
    COLORS.chartAccent,
    COLORS.chartAccent,
    COLORS.chartAccent,
    COLORS.chartAccentFaint,
  ]);
  expect(COLORS.chartAccentFaint).not.toBe(COLORS.chartAccent);

  const tooltip = option.tooltip as TooltipComponentOption;
  const pointAt = (index: number): string =>
    (tooltip.formatter as (params: { dataIndex: number }[]) => string)([
      { dataIndex: index },
    ]);
  expect(pointAt(1)).toBe("2026/10<br/>0 筆，0 元");
  expect(pointAt(3)).toBe("2026/12（進行中）<br/>2 筆，130 元");
});

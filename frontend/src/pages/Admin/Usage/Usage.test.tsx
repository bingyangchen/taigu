import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  BarSeriesOption,
  EChartsOption,
  LineSeriesOption,
  TooltipComponentOption,
} from "echarts";
import { expect, test } from "vitest";

import { COLORS } from "../../../styles/tokens";
import {
  EMPTY_USAGE,
  makeDays,
  makeReport,
  openAdmin,
  SUPERUSER_ACCOUNT,
} from "../../../testing/admin";
import { getChartOption } from "../../../testing/chart";
import type { RetentionWeek, UsageResponse, UsageSummary } from "../../../types";

const user = userEvent.setup();

const IN_PROGRESS = { status: "in_progress", count: null, percent: null } as const;
const NO_SIGNUPS = { status: "no_signups", count: null, percent: null } as const;

function makeUsage(overrides: Partial<UsageResponse>): UsageResponse {
  return { ...EMPTY_USAGE, ...overrides };
}

function makeSummary(overrides: Partial<UsageSummary>): UsageSummary {
  return { ...EMPTY_USAGE.summary, ...overrides };
}

async function openUsage(usage: UsageResponse): Promise<void> {
  openAdmin("/admin/usage", { usage: { body: usage } });

  // The heading shows while loading too; this description shows once loaded.
  await screen.findByText(/^摘要數字統計到昨天/);
}

/** The summary number under `label`, as its value and its change. */
async function findMetric(label: string): Promise<HTMLElement> {
  return (await screen.findByText(label)).parentElement as HTMLElement;
}

const getChanges = (metric: HTMLElement): HTMLElement[] =>
  within(metric)
    .queryAllByText(/人$/u)
    .filter((element) => element.tagName === "SPAN");

/** The activity chart and the signup chart, in the order the page shows them. */
function getDailyCharts(): [EChartsOption, EChartsOption] {
  const [activity, signups] = screen.getAllByTestId("chart").map(getChartOption);
  return [activity, signups];
}

function getLabels(option: EChartsOption): unknown[] {
  return (option.xAxis as { data: unknown[] }).data;
}

/** What the chart's tooltip shows when the pointer is on the day at `index`. */
function pointAt(option: EChartsOption, index: number): string {
  const tooltip = option.tooltip as TooltipComponentOption;
  const formatter = tooltip.formatter as (params: { dataIndex: number }[]) => string;
  return formatter([{ dataIndex: index }]);
}

function getRows(): string[][] {
  const table = screen.getByRole("table");
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent ?? ""),
    );
}

test("[ADMIN-R6.3] writes a drop from 7 days ago", async () => {
  await openUsage(
    makeUsage({ summary: makeSummary({ dau: { value: 2, change: -3 } }) }),
  );

  const dau = await findMetric("每日活躍（DAU）");
  expect(dau).toHaveTextContent("2人");
  expect(within(dau).getByText("▼ −3 人")).toBeInTheDocument();
});

test("[ADMIN-R6.4] writes ±0 without a change from 7 days ago", async () => {
  await openUsage(
    makeUsage({ summary: makeSummary({ dau: { value: 2, change: 0 } }) }),
  );

  const dau = await findMetric("每日活躍（DAU）");
  expect(dau).toHaveTextContent("2人");
  expect(within(dau).getByText("±0 人")).toBeInTheDocument();
});

test("[ADMIN-R6.5] shows no active users before the recording started", async () => {
  await openUsage(
    makeUsage({
      recording_started_on: "2026-12-10",
      summary: makeSummary({
        dau: null,
        wau: null,
        mau: null,
        registered: { value: 412, change: 15 },
      }),
    }),
  );

  for (const label of ["每日活躍（DAU）", "7 天活躍（WAU）", "30 天活躍（MAU）"]) {
    const metric = await findMetric(label);
    expect(metric).toHaveTextContent(`${label}尚未開始記錄`);
    expect(getChanges(metric)).toEqual([]);
  }
  const registered = await findMetric("累計註冊");
  expect(registered).toHaveTextContent("412人");
  expect(within(registered).getByText("▲ +15 人")).toBeInTheDocument();
});

test("[ADMIN-R6.11] writes a rise from 7 days ago", async () => {
  await openUsage(
    makeUsage({ summary: makeSummary({ dau: { value: 5, change: 3 } }) }),
  );

  const dau = await findMetric("每日活躍（DAU）");
  expect(dau).toHaveTextContent("5人");
  expect(within(dau).getByText("▲ +3 人")).toBeInTheDocument();
});

test("[ADMIN-R7.1] draws 90 days and then every day since the recording started", async () => {
  const { backend } = openAdmin("/admin/usage", {
    usage: {
      body: makeUsage({
        recording_started_on: "2026-06-01",
        days: makeDays("2026-09-12", "2026-12-10"),
      }),
    },
  });
  backend.on("get", "admin/usage/daily", {
    body: { days: makeDays("2026-06-01", "2026-12-10") },
  });
  await screen.findAllByTestId("chart");

  expect(screen.getByRole("tab", { name: "90 天" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  for (const option of getDailyCharts()) {
    const labels = getLabels(option);
    expect(labels).toHaveLength(90);
    expect([labels[0], labels.at(-1)]).toEqual(["9/12", "12/10"]);
  }

  await user.click(screen.getByRole("tab", { name: "全部" }));

  await screen.findAllByTestId("chart");
  for (const option of getDailyCharts()) {
    const labels = getLabels(option);
    expect(labels).toHaveLength(193);
    expect([labels[0], labels.at(-1)]).toEqual(["6/1", "12/10"]);
  }
  expect(backend.requestsTo("get", "admin/usage/daily")).toHaveLength(1);
});

test("[ADMIN-R7.4] draws today as in progress", async () => {
  const days = makeDays("2026-11-01", "2026-12-10", (date) => ({
    dau: date === "2026-12-10" ? 4 : 2,
    wau: 6,
    mau: 9,
    signups: date === "2026-12-10" ? 3 : 1,
  }));
  await openUsage(makeUsage({ days }));
  await screen.findAllByTestId("chart");
  const [activity, signups] = getDailyCharts();
  const today = days.length - 1;

  const dauSeries = (activity.series as LineSeriesOption[]).filter(
    (series) => series.name === "DAU",
  );
  const [solid, dashed] = dauSeries;
  expect(solid.lineStyle?.type).toBeUndefined();
  expect((solid.data as unknown[])[today]).toBeNull();
  expect((solid.data as unknown[])[today - 1]).toBe(2);
  expect(dashed.lineStyle?.type).toBe("dashed");
  expect((dashed.data as unknown[]).slice(today - 1)).toEqual([2, 4]);
  expect(
    (dashed.data as unknown[]).slice(0, today - 1).every((value) => value === null),
  ).toBe(true);

  const bars = (signups.series as BarSeriesOption[])[0].data as {
    itemStyle: { color: string };
  }[];
  expect(bars[today].itemStyle.color).toBe(COLORS.chartAccentFaint);
  expect(bars.slice(0, today).map((bar) => bar.itemStyle.color)).toEqual(
    Array(today).fill(COLORS.chartAccentSoft),
  );
  expect(COLORS.chartAccentFaint).not.toBe(COLORS.chartAccentSoft);

  expect(pointAt(activity, today)).toBe(
    "2026/12/10（進行中）<br/>DAU 4 人<br/>WAU 6 人<br/>MAU 9 人",
  );
  expect(pointAt(signups, today)).toBe("2026/12/10（進行中）<br/>新註冊 3 人");
  expect(pointAt(signups, today - 1)).toBe("2026/12/09<br/>新註冊 1 人");
});

test("[ADMIN-R7.5] marks the days whose 30 days start before the recording", async () => {
  const days = makeDays("2026-11-01", "2026-12-10", (date) => ({
    is_incomplete: date <= "2026-11-29",
  }));
  await openUsage(makeUsage({ days }));
  await screen.findAllByTestId("chart");
  const [activity] = getDailyCharts();

  const markAreas = (activity.series as LineSeriesOption[]).flatMap((series) =>
    series.markArea ? [series.markArea] : [],
  );
  expect(markAreas).toHaveLength(1);
  expect(markAreas[0].data).toEqual([[{ xAxis: 0 }, { xAxis: 28 }]]);
  expect(markAreas[0].itemStyle?.color).toBe(COLORS.chartIncompleteArea);
  expect(getLabels(activity).slice(28, 30)).toEqual(["11/29", "11/30"]);
  expect(screen.getByText("資料不完整")).toBeInTheDocument();
  expect(pointAt(activity, 0)).toContain("30 天的區間早於使用紀錄開始");
  expect(pointAt(activity, 29)).not.toContain("30 天的區間早於使用紀錄開始");
});

test("[ADMIN-R8.9] shows the cells whose days are not over as in progress", async () => {
  const complete = { status: "complete", count: 3, percent: 60 } as const;
  const retention: RetentionWeek[] = [
    {
      week_start: "2026-12-07",
      signups: 2,
      day_1: IN_PROGRESS,
      day_7: IN_PROGRESS,
      day_30: IN_PROGRESS,
    },
    {
      week_start: "2026-11-30",
      signups: 5,
      day_1: IN_PROGRESS,
      day_7: IN_PROGRESS,
      day_30: IN_PROGRESS,
    },
    {
      week_start: "2026-11-23",
      signups: 5,
      day_1: complete,
      day_7: IN_PROGRESS,
      day_30: IN_PROGRESS,
    },
  ];
  await openUsage(makeUsage({ recording_started_on: "2026-11-01", retention }));
  await screen.findByRole("table");

  expect(getRows()).toEqual([
    ["2026/12/07 週", "2 人", "進行中", "進行中", "進行中"],
    ["2026/11/30 週", "5 人", "進行中", "進行中", "進行中"],
    ["2026/11/23 週", "5 人", "3 人60%", "進行中", "進行中"],
  ]);
});

test("[ADMIN-R8.14] shows a week without signups as dashes", async () => {
  const retention: RetentionWeek[] = [
    {
      week_start: "2026-11-30",
      signups: 0,
      day_1: NO_SIGNUPS,
      day_7: NO_SIGNUPS,
      day_30: NO_SIGNUPS,
    },
    {
      week_start: "2026-11-23",
      signups: 5,
      day_1: { status: "complete", count: 3, percent: 60 },
      day_7: IN_PROGRESS,
      day_30: IN_PROGRESS,
    },
  ];
  await openUsage(makeUsage({ retention }));
  await screen.findByRole("table");

  expect(getRows()[0]).toEqual(["2026/11/30 週", "0 人", "–", "–", "–"]);
});

test("[ADMIN-R14.1] retries the usage page once the backend answers", async () => {
  const { backend } = openAdmin("/admin/issue-reports", {
    reports: { reports: [makeReport(1)], next_cursor: null },
  });
  await screen.findByText("user1@example.com");

  for (const endpoint of [
    "account/me",
    "admin/issue-reports/unhandled-count",
    "admin/usage",
  ]) {
    backend.on("get", endpoint, "network-error");
  }
  const nav = within(screen.getByRole("navigation", { name: "後台" }));
  await user.click(nav.getByRole("link", { name: "使用情況" }));

  const failure = await screen.findByRole("alert");
  expect(failure).toHaveTextContent("無法載入資料。");
  expect(screen.queryAllByTestId("chart")).toEqual([]);

  backend.on("get", "account/me", { body: SUPERUSER_ACCOUNT });
  backend.on("get", "admin/usage", {
    body: makeUsage({
      days: makeDays("2026-11-01", "2026-12-10"),
      retention: [
        {
          week_start: "2026-11-30",
          signups: 0,
          day_1: NO_SIGNUPS,
          day_7: NO_SIGNUPS,
          day_30: NO_SIGNUPS,
        },
      ],
    }),
  });
  await user.click(within(failure).getByRole("button", { name: "重試" }));

  expect(await screen.findAllByTestId("chart")).toHaveLength(2);
  expect(await findMetric("每日活躍（DAU）")).toHaveTextContent("2人");
  expect(screen.getByRole("table")).toBeInTheDocument();
  expect(screen.queryByText("無法載入資料。")).not.toBeInTheDocument();
});

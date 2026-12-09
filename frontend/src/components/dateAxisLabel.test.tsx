/** @vitest-environment node */

import { describe, expect, test } from "vitest";

import { dateStringToDate, getDateStringList, isWeekend } from "../utils/date";
import { makeDateAxisLabel } from "./dateAxisLabel";

function makeDailyDates(firstDate: string, lastDate: string): string[] {
  return getDateStringList(dateStringToDate(firstDate), dateStringToDate(lastDate));
}

// Returns each labeled date with its label, in axis order.
function getLabels(dates: string[], isNarrowLayout: boolean): string[][] {
  const { interval, formatter } = makeDateAxisLabel(dates, isNarrowLayout);
  return dates.flatMap((date, index) =>
    interval(index) ? [[date, formatter(date, index)]] : [],
  );
}

describe.each([true, false])("isNarrowLayout: %s", (isNarrowLayout) => {
  test("labels 30 days at each Monday", () => {
    expect(
      getLabels(makeDailyDates("2026-11-10", "2026-12-09"), isNarrowLayout),
    ).toEqual([
      ["2026-11-16", "11/16"],
      ["2026-11-23", "11/23"],
      ["2026-11-30", "11/30"],
      ["2026-12-07", "12/7"],
    ]);
  });

  test("labels 91 days at the first of each month", () => {
    expect(
      getLabels(makeDailyDates("2026-09-10", "2026-12-09"), isNarrowLayout),
    ).toEqual([
      ["2026-10-01", "10月"],
      ["2026-11-01", "11月"],
      ["2026-12-01", "12月"],
    ]);
  });

  test("labels a year every two months, with the year in January", () => {
    expect(
      getLabels(makeDailyDates("2025-12-10", "2026-12-09"), isNarrowLayout),
    ).toEqual([
      ["2026-01-01", "2026"],
      ["2026-03-01", "3月"],
      ["2026-05-01", "5月"],
      ["2026-07-01", "7月"],
      ["2026-09-01", "9月"],
      ["2026-11-01", "11月"],
    ]);
  });

  test("labels a lone date", () => {
    expect(getLabels(["2026-12-09"], isNarrowLayout)).toEqual([["2026-12-09", "12/9"]]);
  });
});

test("labels two years every three months in the wide layout", () => {
  // 2025-01-01 is too close to the left edge to keep its label.
  expect(getLabels(makeDailyDates("2024-12-10", "2026-12-09"), false)).toEqual([
    ["2025-04-01", "4月"],
    ["2025-07-01", "7月"],
    ["2025-10-01", "10月"],
    ["2026-01-01", "2026"],
    ["2026-04-01", "4月"],
    ["2026-07-01", "7月"],
    ["2026-10-01", "10月"],
  ]);
});

test("labels two years every six months in the narrow layout", () => {
  // 2025-01-01 is too close to the left edge to keep its label.
  expect(getLabels(makeDailyDates("2024-12-10", "2026-12-09"), true)).toEqual([
    ["2025-07-01", "7月"],
    ["2026-01-01", "2026"],
    ["2026-07-01", "7月"],
  ]);
});

test("labels eight years by year in the wide layout and every two years in the narrow one", () => {
  const dates = makeDailyDates("2018-12-10", "2026-12-09");
  expect(getLabels(dates, false).map(([, label]) => label)).toEqual([
    "2020",
    "2021",
    "2022",
    "2023",
    "2024",
    "2025",
    "2026",
  ]);
  expect(getLabels(dates, true).map(([, label]) => label)).toEqual([
    "2020",
    "2022",
    "2024",
    "2026",
  ]);
});

test("labels 8 days every other day in the narrow layout", () => {
  // Every day would be 7 labels, over the cap, and every Monday only one.
  expect(getLabels(makeDailyDates("2026-12-02", "2026-12-09"), true)).toEqual([
    ["2026-12-03", "12/3"],
    ["2026-12-05", "12/5"],
    ["2026-12-07", "12/7"],
    ["2026-12-09", "12/9"],
  ]);
});

test("labels a few days by day", () => {
  expect(getLabels(makeDailyDates("2026-12-06", "2026-12-09"), true)).toEqual([
    ["2026-12-07", "12/7"],
    ["2026-12-08", "12/8"],
    ["2026-12-09", "12/9"],
  ]);
});

test("puts a label on the first trading day of a period", () => {
  // Market closing data skips weekends: 2026-03-01 is a Sunday.
  const dates = makeDailyDates("2025-12-10", "2026-12-09").filter(
    (date) => !isWeekend(date),
  );
  expect(getLabels(dates, true)).toContainEqual(["2026-03-02", "3月"]);
});

test("leaves out a boundary next to the label before it in the wide layout", () => {
  // The data misses the week of 2026-11-16, so the Mondays before and after that week
  // would label neighboring points.
  const dates = makeDailyDates("2026-10-12", "2026-12-09").filter(
    (date) => date <= "2026-11-09" || date >= "2026-11-24",
  );
  const labels = getLabels(dates, false).map(([date]) => date);
  expect(labels).toContain("2026-11-09");
  expect(labels).not.toContain("2026-11-24");
});

test("leaves out a boundary next to the left edge", () => {
  // A label is centered on its date, so one this close to the chart's left edge would
  // be cut off; 2026-11-16 is the first Monday.
  expect(getLabels(makeDailyDates("2026-11-15", "2026-12-14"), true)[0]).toEqual([
    "2026-11-23",
    "11/23",
  ]);
});

test("labels 91 days of trading data by month in the narrow layout", () => {
  // Dates missing from the data leave fewer weekly labels than the cap after spacing,
  // but the step still follows the boundaries the whole span has.
  const dates = makeDailyDates("2026-09-10", "2026-12-09").filter(
    (date) => !isWeekend(date),
  );
  expect(getLabels(dates, true).map(([, label]) => label)).toEqual([
    "10月",
    "11月",
    "12月",
  ]);
});

test("keeps a six-month step when spacing would let a finer step fit", () => {
  expect(
    getLabels(makeDailyDates("2024-11-15", "2026-12-09"), true).map(
      ([, label]) => label,
    ),
  ).toEqual(["2025", "7月", "2026", "7月"]);
});

test("keeps labels of trading data off neighboring points", () => {
  // Friday, Monday, and Tuesday each start a new 2-day period.
  const dates = makeDailyDates("2026-11-26", "2026-12-09").filter(
    (date) => !isWeekend(date),
  );
  expect(getLabels(dates, true)).toEqual([
    ["2026-11-27", "11/27"],
    ["2026-12-01", "12/1"],
    ["2026-12-03", "12/3"],
    ["2026-12-07", "12/7"],
    ["2026-12-09", "12/9"],
  ]);
});

test("labels 8 days every other day whatever day they start on", () => {
  expect(getLabels(makeDailyDates("2026-12-05", "2026-12-12"), true)).toEqual([
    ["2026-12-06", "12/6"],
    ["2026-12-08", "12/8"],
    ["2026-12-10", "12/10"],
    ["2026-12-12", "12/12"],
  ]);
});

test("keeps a month label after a holiday closure in trading data", () => {
  const closedDates = new Set([
    ...makeDailyDates("2026-02-12", "2026-02-20"),
    "2026-02-27",
  ]);
  const dates = makeDailyDates("2025-11-03", "2026-12-09").filter(
    (date) => !isWeekend(date) && !closedDates.has(date),
  );
  expect(getLabels(dates, true).map(([, label]) => label)).toEqual([
    "2026",
    "3月",
    "5月",
    "7月",
    "9月",
    "11月",
  ]);
});

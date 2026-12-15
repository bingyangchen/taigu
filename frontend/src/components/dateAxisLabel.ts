import { getDaysBetween, parseDate } from "../utils/date";

type CalendarUnit = "day" | "week" | "month" | "year";

interface TickStep {
  unit: CalendarUnit;
  count: number;
}

// From finest to coarsest. Week, month, and year steps count from a fixed start, so the
// dates they mark do not depend on where the axis starts: a 3-month step marks January,
// April, July, and October. Day steps count data points back from the last one instead,
// so the latest date gets a label, and on trading data a 2-day step marks every other
// trading day rather than putting Friday and Monday on neighboring points.
const TICK_STEPS: TickStep[] = [
  { unit: "day", count: 1 },
  { unit: "day", count: 2 },
  { unit: "week", count: 1 },
  { unit: "month", count: 1 },
  { unit: "month", count: 2 },
  { unit: "month", count: 3 },
  { unit: "month", count: 6 },
  { unit: "year", count: 1 },
  { unit: "year", count: 2 },
  { unit: "year", count: 5 },
];

const NARROW_LAYOUT_MAX_LABELS = 6;
const WIDE_LAYOUT_MAX_LABELS = 9;

interface CalendarDate {
  year: number;
  // 0 for January, so that periods of several months start in January.
  month: number;
  day: number;
  // Days since 1970-01-01, which was a Thursday.
  dayNumber: number;
}

/**
 * Labels a category axis of `dates` (YYYY-MM-DD, ascending) at calendar boundaries:
 * each label sits on a date, every other date, or the first date of a new week (from
 * Monday), month, or year period, using the finest step that keeps the label count
 * within the layout's cap.
 * Day and week labels read "11/16", month labels "12月", and a label in January or of
 * a year period reads the year, so a span longer than a year shows which year is which.
 */
export function makeDateAxisLabel(dates: string[], isNarrowLayout: boolean) {
  const indexToLabel = makeIndexToLabel(dates, isNarrowLayout);
  return {
    interval: (index: number) => indexToLabel.has(index),
    formatter: (_date: string, index: number) => indexToLabel.get(index) ?? "",
  };
}

function makeIndexToLabel(
  dates: string[],
  isNarrowLayout: boolean,
): Map<number, string> {
  const calendarDates = dates.map(parseCalendarDate);
  if (calendarDates.length === 1) {
    // ECharts centers a lone point, so its label cannot be cut at the edge.
    return new Map([[0, formatDayLabel(calendarDates[0])]]);
  }

  const maxLabels = isNarrowLayout ? NARROW_LAYOUT_MAX_LABELS : WIDE_LAYOUT_MAX_LABELS;
  const step =
    TICK_STEPS.find(
      (candidate) => getBoundaryIndexes(calendarDates, candidate).length <= maxLabels,
    ) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const boundaryIndexes = getBoundaryIndexes(calendarDates, step);

  const lastIndex = calendarDates.length - 1;
  const gapAtCap = lastIndex / maxLabels;
  // Dates missing from the data, such as weekends or a holiday closure in trading data,
  // can put boundaries close together, and a label is centered on its point, where in the
  // narrow layout the chart's left edge is the screen edge. Both distances are fractions
  // of the gap at the cap, sized for the widest label of the step on the narrowest chart,
  // the narrow market index chart, where that gap is 43px:
  // - Day labels ("11/16") are 30px at 11px, so labels 3/4 of the gap apart are 3px
  //   clear, and a label 1/2 of the gap from the edge is 7px clear.
  // - Month and year labels ("2026") are 26px, so labels 2/3 of the gap apart are 2px
  //   clear, and a label 1/3 of the gap from the edge is 1px clear.
  const isDayLabel = step.unit === "day" || step.unit === "week";
  const minGap = gapAtCap * (isDayLabel ? 3 / 4 : 2 / 3);
  let previousLabelIndex = gapAtCap * (isDayLabel ? 1 / 2 : 1 / 3) - minGap;
  const indexToLabel = new Map<number, string>();
  for (const index of boundaryIndexes) {
    if (index - previousLabelIndex < minGap) continue;
    indexToLabel.set(index, formatLabel(calendarDates[index], step.unit));
    previousLabelIndex = index;
  }
  return indexToLabel;
}

// The first point is never a boundary: a label centered on it would be cut off.
function getBoundaryIndexes(calendarDates: CalendarDate[], step: TickStep): number[] {
  const boundaryIndexes: number[] = [];
  const lastIndex = calendarDates.length - 1;
  for (let index = 1; index < calendarDates.length; index++) {
    if (
      getPeriodKey(calendarDates[index], lastIndex - index, step) !==
      getPeriodKey(calendarDates[index - 1], lastIndex - index + 1, step)
    ) {
      boundaryIndexes.push(index);
    }
  }
  return boundaryIndexes;
}

function getPeriodKey(
  calendarDate: CalendarDate,
  pointsFromLast: number,
  step: TickStep,
): number {
  switch (step.unit) {
    case "day":
      // A period starts on the last point and on every `step.count`th point before it.
      return Math.ceil(pointsFromLast / step.count);
    case "week":
      // Adding 3 makes Monday, 1970-01-05 (day 4), the first day of week 1.
      return Math.floor((calendarDate.dayNumber + 3) / (7 * step.count));
    case "month":
      return Math.floor((calendarDate.year * 12 + calendarDate.month) / step.count);
    case "year":
      return Math.floor(calendarDate.year / step.count);
  }
}

function formatLabel(calendarDate: CalendarDate, unit: CalendarUnit): string {
  if (unit === "day" || unit === "week") return formatDayLabel(calendarDate);
  if (unit === "month" && calendarDate.month !== 0) {
    return `${calendarDate.month + 1}月`;
  }
  return String(calendarDate.year);
}

function formatDayLabel(calendarDate: CalendarDate): string {
  return `${calendarDate.month + 1}/${calendarDate.day}`;
}

function parseCalendarDate(dateString: string): CalendarDate {
  const { year, month, day } = parseDate(dateString);
  return {
    year,
    month: month - 1,
    day,
    dayNumber: getDaysBetween("1970-01-01", dateString),
  };
}

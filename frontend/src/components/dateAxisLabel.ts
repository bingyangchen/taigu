type CalendarUnit = "day" | "week" | "month" | "year";

interface TickStep {
  unit: CalendarUnit;
  count: number;
}

// From finest to coarsest. Month and year steps count from January and from year 0,
// so a 3-month step marks January, April, July, and October.
const TICK_STEPS: TickStep[] = [
  { unit: "day", count: 1 },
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
const MILLISECONDS_PER_DAY = 86400000;

interface CalendarDate {
  year: number;
  // 0 for January, as in Date.
  month: number;
  day: number;
  // Days since 1970-01-01, which was a Thursday.
  dayNumber: number;
}

/**
 * Labels a category axis of `dates` (YYYY-MM-DD, ascending) at calendar boundaries:
 * each label sits on the first date of a new day, week (from Monday), month, or year
 * period, using the finest period that keeps the label count within the layout's cap.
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
  let indexToLabel = new Map<number, string>();
  for (const step of TICK_STEPS) {
    indexToLabel = makeStepLabels(calendarDates, step, maxLabels);
    if (indexToLabel.size <= maxLabels) break;
  }
  return indexToLabel;
}

function makeStepLabels(
  calendarDates: CalendarDate[],
  step: TickStep,
  maxLabels: number,
): Map<number, string> {
  const lastIndex = calendarDates.length - 1;
  const gapAtCap = lastIndex / maxLabels;
  // A label sits at least half the gap at the cap after the one before it, since dates
  // missing from the data can put two boundaries on neighboring points.
  const minGap = gapAtCap / 2;
  // A label is centered on its point, and in the narrow layout the chart's left edge is
  // the screen edge. Within a quarter of the gap at the cap, about half a label's width
  // on the narrowest chart of each layout, the first label would be cut off.
  let previousLabelIndex = gapAtCap / 4 - minGap;
  const indexToLabel = new Map<number, string>();
  for (let index = 1; index <= lastIndex; index++) {
    const calendarDate = calendarDates[index];
    if (
      index - previousLabelIndex >= minGap &&
      getPeriodKey(calendarDate, step) !== getPeriodKey(calendarDates[index - 1], step)
    ) {
      indexToLabel.set(index, formatLabel(calendarDate, step.unit));
      previousLabelIndex = index;
    }
  }
  return indexToLabel;
}

function getPeriodKey(calendarDate: CalendarDate, step: TickStep): number {
  switch (step.unit) {
    case "day":
      return Math.floor(calendarDate.dayNumber / step.count);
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
  if (unit === "month" && calendarDate.month !== 0)
    return `${calendarDate.month + 1}月`;
  return String(calendarDate.year);
}

function formatDayLabel(calendarDate: CalendarDate): string {
  return `${calendarDate.month + 1}/${calendarDate.day}`;
}

function parseCalendarDate(dateString: string): CalendarDate {
  const [year, month, day] = dateString.split("-").map(Number);
  return {
    year,
    month: month - 1,
    day,
    dayNumber: Date.UTC(year, month - 1, day) / MILLISECONDS_PER_DAY,
  };
}

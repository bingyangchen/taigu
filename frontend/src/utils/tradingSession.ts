import { useEffect, useState } from "react";

import { MARKET_CLOSE_MINUTE, MARKET_OPEN_MINUTE_OF_DAY } from "./marketIndex";

const TAIWAN_TIME_ZONE = "Asia/Taipei";
const MILLISECONDS_PER_MINUTE = 60_000;

const taiwanTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TAIWAN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function getTaiwanTime(now: Date): { date: string; millisecondOfDay: number } {
  const partTypeToValue = Object.fromEntries(
    taiwanTimeFormat.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return {
    date: `${partTypeToValue.year}-${partTypeToValue.month}-${partTypeToValue.day}`,
    millisecondOfDay:
      (Number(partTypeToValue.hour) * 60 + Number(partTypeToValue.minute)) *
        MILLISECONDS_PER_MINUTE +
      Number(partTypeToValue.second) * 1000 +
      now.getMilliseconds(),
  };
}

/** The date in Taiwan at `now`, which the exchange's dates follow. */
export function getTaiwanDate(now: Date): string {
  return getTaiwanTime(now).date;
}

/** The year in Taiwan at `now`, which decides "this year" wherever Taigu shows one. */
export function getTaiwanYear(now: Date): number {
  return Number(getTaiwanTime(now).date.slice(0, 4));
}

function getMillisecondsLeftInSession(
  indexDate: string | null,
  now: Date,
): number | null {
  const { date, millisecondOfDay } = getTaiwanTime(now);
  if (indexDate !== date) return null;
  const start = MARKET_OPEN_MINUTE_OF_DAY * MILLISECONDS_PER_MINUTE;
  const end =
    (MARKET_OPEN_MINUTE_OF_DAY + MARKET_CLOSE_MINUTE) * MILLISECONDS_PER_MINUTE;
  return millisecondOfDay >= start && millisecondOfDay < end
    ? end - millisecondOfDay
    : null;
}

/**
 * Turns false at 13:30 by itself, because on the Free plan the next refresh can be
 * minutes later. A quote dated today only arrives after 09:00, so the start needs no
 * timer.
 */
export function useIsInTradingSession(indexDate: string | null): boolean {
  const [sessionEndCheckCount, setSessionEndCheckCount] = useState(0);
  const isInSession = getMillisecondsLeftInSession(indexDate, new Date()) !== null;

  // Set again after it fires, in case it fired a little before 13:30, but not on every
  // render.
  useEffect(() => {
    const millisecondsLeft = getMillisecondsLeftInSession(indexDate, new Date());
    if (millisecondsLeft === null) return;
    const timer = setTimeout(
      () => setSessionEndCheckCount((count) => count + 1),
      millisecondsLeft,
    );
    return () => clearTimeout(timer);
  }, [isInSession, indexDate, sessionEndCheckCount]);

  return isInSession;
}

import { useEffect, useState } from "react";

import { getTaiwanTime } from "./date";
import { MARKET_CLOSE_MINUTE, MARKET_OPEN_MINUTE_OF_DAY } from "./marketIndex";

const MILLISECONDS_PER_MINUTE = 60_000;

function getMillisecondsLeftInSession(
  indexDate: string | null,
  now: Date,
): number | null {
  const { date, hour, minute, second } = getTaiwanTime(now);
  if (indexDate !== date) return null;
  const millisecondOfDay =
    (hour * 60 + minute) * MILLISECONDS_PER_MINUTE +
    second * 1000 +
    now.getMilliseconds();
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

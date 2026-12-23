import { useEffect, useReducer } from "react";

/**
 * How long ago, in the coarsest unit that still says something.
 *
 * A task's own date is the only thing on a row that says whether it is still live. An exact
 * timestamp does not: nobody reads "2026-08-04 11:42" and thinks "six weeks"; they read the
 * number and then do the arithmetic, if they bother. The point of the label is to be understood
 * without doing any.
 *
 * Coarse on purpose, and coarser the further back it goes. The difference between eleven and
 * twelve minutes is not worth a word, and the difference between one week and two is the whole
 * reason this exists.
 */
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The two marks on the scale, and what the row is colored by. Seconds, like the timestamps. */
export const WEEK = 7 * DAY;
export const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/** at and now are unix seconds, which is what the API speaks. */
export function ago(at: number, now: number = Date.now() / 1000): string {
  const since = Math.max(0, Math.floor(now - at));

  // A clock a few seconds out of step would otherwise say a task was touched in the future.
  if (since < MINUTE) return "just now";
  if (since < HOUR) return count(since / MINUTE, "min");
  if (since < DAY) return count(since / HOUR, "hour");
  if (since < WEEK) return count(since / DAY, "day");
  if (since < MONTH) return count(since / WEEK, "week");
  if (since < YEAR) return count(since / MONTH, "month");
  return count(since / YEAR, "year");
}

/** How long until, on the same scale: what a snoozed task shows where a todo shows its age. */
export function ahead(at: number, now: number = Date.now() / 1000): string {
  const until = Math.max(0, Math.ceil(at - now));

  if (until < MINUTE) return "any moment";
  return `in ${span(until)}`;
}

function span(seconds: number): string {
  if (seconds < HOUR) return units(seconds / MINUTE, "min");
  if (seconds < DAY) return units(seconds / HOUR, "hour");
  if (seconds < WEEK) return units(seconds / DAY, "day");
  if (seconds < MONTH) return units(seconds / WEEK, "week");
  if (seconds < YEAR) return units(seconds / MONTH, "month");
  return units(seconds / YEAR, "year");
}

/** "1 week ago", "3 weeks ago" — the plural is the only thing that varies. */
function count(n: number, unit: string): string {
  return `${units(n, unit)} ago`;
}

function units(n: number, unit: string): string {
  const whole = Math.floor(n);
  return `${whole} ${unit}${whole === 1 ? "" : "s"}`;
}

/**
 * Draws what is under it again twice a minute, for the ages there.
 *
 * An age is worked out as it is drawn, and a page nobody touches is not drawn again: "closed just
 * now" went on saying so until something changed. Asked for once, at the top of the app, since
 * nothing below holds on to what it drew.
 */
export function useAges(): void {
  const [, draw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = window.setInterval(draw, 30_000);
    return () => window.clearInterval(timer);
  }, []);
}

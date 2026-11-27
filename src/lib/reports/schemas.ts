import { z } from "zod";
import {
  REPORT_RANGES,
  REPORT_SORTS,
  type ReportRange,
  type ReportSort,
  type ReportWindow,
} from "./types";

export const reportRangeSchema = z.enum(REPORT_RANGES);

/** Unknown query values fall back to today instead of failing the page. */
export function parseReportRange(value: unknown): ReportRange {
  const parsed = reportRangeSchema.safeParse(value);
  return parsed.success ? parsed.data : "today";
}

/** Unknown sort values fall back to best sellers instead of failing the page. */
export function parseReportSort(value: unknown): ReportSort {
  const parsed = z.enum(REPORT_SORTS).safeParse(value);
  return parsed.success ? parsed.data : "revenue-desc";
}

const RANGE_DAYS: Record<ReportRange, number> = {
  today: 1,
  "7d": 7,
  "30d": 30,
};

function offsetMs(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return (
    Date.UTC(
      value("year"),
      value("month") - 1,
      value("day"),
      value("hour"),
      value("minute"),
      value("second"),
    ) - Math.floor(instant.getTime() / 1000) * 1000
  );
}

/** Local calendar midnight for a restaurant's timezone, converted to UTC. */
function localMidnight(
  now: Date,
  timeZone: string,
  dayOffset: number,
): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const wallClockUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day") + dayOffset,
  );
  // Two passes handle a DST change at the boundary.
  let instant = new Date(wallClockUtc - offsetMs(new Date(wallClockUtc), timeZone));
  instant = new Date(wallClockUtc - offsetMs(instant, timeZone));
  return instant;
}

/**
 * Ranges start at local midnight for the restaurant so "today" means the
 * restaurant's day, not the server's UTC day. Unknown timezones fall back to
 * UTC; `to` is always the current instant so future rows are excluded.
 */
export function reportWindow(
  range: ReportRange,
  now: Date,
  timeZone = "UTC",
): ReportWindow {
  const days = RANGE_DAYS[range];
  let from: Date;
  try {
    from = localMidnight(now, timeZone, -(days - 1));
  } catch {
    from = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() - (days - 1),
      ),
    );
  }
  return { from, to: new Date(now.getTime()) };
}

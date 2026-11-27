import { z } from "zod";
import { REPORT_RANGES, type ReportRange, type ReportWindow } from "./types";

export const reportRangeSchema = z.enum(REPORT_RANGES);

/** Unknown query values fall back to today instead of failing the page. */
export function parseReportRange(value: unknown): ReportRange {
  const parsed = reportRangeSchema.safeParse(value);
  return parsed.success ? parsed.data : "today";
}

const RANGE_DAYS: Record<ReportRange, number> = {
  today: 1,
  "7d": 7,
  "30d": 30,
};

/**
 * Date ranges are computed from UTC day boundaries so server and tests agree
 * regardless of the host timezone. `to` is the current instant, so future rows
 * are never included in a report.
 */
export function reportWindow(range: ReportRange, now: Date): ReportWindow {
  const days = RANGE_DAYS[range];
  const from = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - (days - 1),
    ),
  );
  return { from, to: new Date(now.getTime()) };
}

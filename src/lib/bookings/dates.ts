/** Calendar helpers for the guest booking picker. All dates are date-only strings. */

export const BOOKING_DAY_COUNT = 14;

/** Calendar date in a restaurant's timezone, as `YYYY-MM-DD`. */
export function todayInTimeZone(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";

  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function addDaysToDateString(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day));
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function getBookingDayDates(
  today: string,
  count: number = BOOKING_DAY_COUNT,
): string[] {
  return Array.from({ length: count }, (_, index) =>
    addDaysToDateString(today, index),
  );
}

export function formatBookingDayParts(date: string, locale: string) {
  const instant = new Date(`${date}T12:00:00Z`);
  const weekday = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    timeZone: "UTC",
  }).format(instant);
  const dayMonth = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(instant);
  const full = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(instant);
  return { weekday, dayMonth, full };
}

export function formatBookingTime(time: string, locale: string): string {
  const [hour, minute] = time.split(":").map(Number);
  const instant = new Date(Date.UTC(2000, 0, 1, hour, minute));
  return new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(instant);
}

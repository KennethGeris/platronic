import { formatBookingTime } from "@/lib/bookings/dates";

/** Weekday numbers match PostgreSQL `extract(dow date)`: 0 is Sunday. */
export const WEEKDAYS = [
  { value: 0, en: "Sunday", fr: "Dimanche" },
  { value: 1, en: "Monday", fr: "Lundi" },
  { value: 2, en: "Tuesday", fr: "Mardi" },
  { value: 3, en: "Wednesday", fr: "Mercredi" },
  { value: 4, en: "Thursday", fr: "Jeudi" },
  { value: 5, en: "Friday", fr: "Vendredi" },
  { value: 6, en: "Saturday", fr: "Samedi" },
] as const;

export type Weekday = (typeof WEEKDAYS)[number]["value"];

export type WeeklyHourInput = {
  weekday: Weekday;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
};

export type OpeningWindow = {
  open: string;
  close: string;
};

export type ClosureInput = {
  startsOn: string;
  endsOn: string;
  reason: string | null;
};

export type DaySchedule = {
  windows: OpeningWindow[];
  closed: boolean;
  reason: string | null;
  /** True when saved hours could not be read, so the UI must not claim them. */
  unavailable?: boolean;
};

/** Restaurants that have not saved hours yet keep the legacy 10–22 window. */
export const DEFAULT_OPEN_TIME = "10:00";
export const DEFAULT_CLOSE_TIME = "22:00";
export const BOOKING_DURATION_MINUTES = 90;

export function defaultWeeklyHours(): WeeklyHourInput[] {
  return WEEKDAYS.map(({ value }) => ({
    weekday: value,
    openTime: DEFAULT_OPEN_TIME,
    closeTime: DEFAULT_CLOSE_TIME,
    isClosed: false,
  }));
}

/** Supabase returns `HH:MM:SS`; forms and the public UI use `HH:MM`. */
export function normalizeTime(value: string): string {
  return value.trim().slice(0, 5);
}

export function timeToMinutes(value: string): number {
  const normalized = normalizeTime(value);
  const [hour, minute] = normalized.split(":").map(Number);
  return hour * 60 + minute;
}

export function weekdayFromDateString(date: string): Weekday {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() as Weekday;
}

type StoredHour = {
  weekday: number;
  open_time: string;
  close_time: string;
  is_closed: boolean;
};

/** Merge stored rows with defaults so a partial migration never hides a day. */
export function normalizeWeeklyHours(rows: readonly StoredHour[]): WeeklyHourInput[] {
  const defaults = defaultWeeklyHours();
  const byWeekday = new Map(
    rows.map((row) => [row.weekday as Weekday, row]),
  );

  return defaults.map((fallback) => {
    const row = byWeekday.get(fallback.weekday);
    if (!row) {
      return fallback;
    }
    return {
      weekday: fallback.weekday,
      openTime: normalizeTime(row.open_time),
      closeTime: normalizeTime(row.close_time),
      isClosed: row.is_closed,
    };
  });
}

/**
 * An inclusive closure range overrides the weekly hours for every date it
 * covers. A day is also closed when no hours are configured or every saved
 * row is marked closed.
 */
export function getDaySchedule(
  weeklyHours: readonly WeeklyHourInput[],
  closures: readonly ClosureInput[],
  date: string,
): DaySchedule {
  // A closure row blocks each date in its range, even with no reason supplied.
  const closure = closures.find(
    (entry) => date >= entry.startsOn && date <= entry.endsOn,
  );
  if (closure) {
    const reason = closure.reason?.trim();
    return { windows: [], closed: true, reason: reason || null };
  }

  const weekday = weekdayFromDateString(date);
  const windows = weeklyHours
    .filter((hour) => hour.weekday === weekday && !hour.isClosed)
    .map((hour) => ({ open: hour.openTime, close: hour.closeTime }))
    .sort((a, b) => timeToMinutes(a.open) - timeToMinutes(b.open));

  if (windows.length === 0) {
    return { windows: [], closed: true, reason: null };
  }

  return { windows, closed: false, reason: null };
}

export function isDateClosed(
  weeklyHours: readonly WeeklyHourInput[],
  closures: readonly ClosureInput[],
  date: string,
): boolean {
  return getDaySchedule(weeklyHours, closures, date).closed;
}

/** A reservation must start inside opening hours and finish before close. */
export function isBookableSlot(
  windows: readonly OpeningWindow[],
  time: string,
  durationMinutes: number = BOOKING_DURATION_MINUTES,
): boolean {
  const start = timeToMinutes(time);
  return windows.some(
    (window) =>
      start >= timeToMinutes(window.open) &&
      start + durationMinutes <= timeToMinutes(window.close),
  );
}

export function googleMapsHref(address: string | null | undefined): string | null {
  const trimmed = address?.trim();
  if (!trimmed) {
    return null;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
}

export function formatHourRange(window: OpeningWindow, locale: string): string {
  return `${formatBookingTime(window.open, locale)}–${formatBookingTime(
    window.close,
    locale,
  )}`;
}

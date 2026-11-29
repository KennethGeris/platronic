import { z } from "zod";
import type { ReservationRow, ReservationStatus } from "@/types/database";

export const RESERVATION_STATUSES = [
  "pending",
  "confirmed",
  "seated",
  "cancelled",
  "no_show",
] as const;

/** Archived bookings do not hold a table and are ignored by overlap checks. */
export const ACTIVE_RESERVATION_STATUSES = [
  "pending",
  "confirmed",
  "seated",
] as const;

const DATE_TIME_LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export const reservationIdSchema = z.string().uuid();
export const reservationStatusSchema = z.enum(RESERVATION_STATUSES);

const customerNameSchema = z.string().trim().min(1).max(120);

/** Form inputs use "" for "no value"; the database stores NULL. */
const nullableTextSchema = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .transform((value) => (value.length > 0 ? value : null));

export const reservationSchema = z.object({
  customerName: customerNameSchema,
  customerPhone: nullableTextSchema(40),
  partySize: z.coerce.number().int().min(1).max(200),
  /** `datetime-local` value in the restaurant's timezone, e.g. 2026-11-27T19:30 */
  reservedAt: z
    .string()
    .trim()
    .regex(DATE_TIME_LOCAL_RE, "Use a date and time")
    .refine((value) => isValidDateTimeLocal(value), "Invalid date and time"),
  durationMinutes: z.coerce.number().int().min(15).max(480).default(90),
  tableId: z
    .union([z.literal(""), z.string().uuid()])
    .transform((value) => (value.length > 0 ? value : null)),
  status: reservationStatusSchema.default("pending"),
  notes: nullableTextSchema(1000),
});

export const reservationStatusInputSchema = z.object({
  id: reservationIdSchema,
  status: reservationStatusSchema,
});

export const reservationDeleteInputSchema = z.object({
  id: reservationIdSchema,
});

/** Raw submitted values so validation errors can repopulate the form. */
export type ReservationFormValues = {
  customerName: string;
  customerPhone: string;
  partySize: string;
  reservedAt: string;
  durationMinutes: string;
  tableId: string;
  status: string;
  notes: string;
};

export function reservationFormValues(
  formData: FormData,
): ReservationFormValues {
  const text = (key: string, fallback = "") => {
    const value = formData.get(key);
    return typeof value === "string" ? value : fallback;
  };

  return {
    customerName: text("customerName"),
    customerPhone: text("customerPhone"),
    partySize: text("partySize", "2"),
    reservedAt: text("reservedAt"),
    durationMinutes: text("durationMinutes", "90"),
    tableId: text("tableId"),
    status: text("status", "pending"),
    notes: text("notes"),
  };
}

/** `datetime-local` values are calendar values, not UTC instants. */
export function isValidDateTimeLocal(value: string): boolean {
  const match = DATE_TIME_LOCAL_RE.exec(value);
  if (!match) {
    return false;
  }

  const [, year, month, day, hour, minute] = match.map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute));

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day &&
    parsed.getUTCHours() === hour &&
    parsed.getUTCMinutes() === minute
  );
}

function readPart(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number {
  const value = parts.find((part) => part.type === type)?.value;
  return value === undefined ? Number.NaN : Number(value);
}

function zonedOffsetMs(instant: Date, timeZone: string): number {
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

  const year = readPart(parts, "year");
  const month = readPart(parts, "month");
  const day = readPart(parts, "day");
  const hour = readPart(parts, "hour");
  const minute = readPart(parts, "minute");
  const second = readPart(parts, "second");

  if (
    [year, month, day, hour, minute, second].some((value) => !Number.isFinite(value))
  ) {
    throw new Error("Invalid timezone");
  }

  return (
    Date.UTC(year, month - 1, day, hour, minute, second) -
    Math.floor(instant.getTime() / 1000) * 1000
  );
}

/** Current wall-clock time in a timezone, formatted for a datetime-local input. */
export function toDateTimeLocal(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(date);

    const pad = (value: number) => String(value).padStart(2, "0");
    return `${readPart(parts, "year")}-${pad(readPart(parts, "month"))}-${pad(
      readPart(parts, "day"),
    )}T${pad(readPart(parts, "hour"))}:${pad(readPart(parts, "minute"))}`;
  } catch {
    return "";
  }
}

/**
 * Convert a restaurant-local datetime-local value to a UTC ISO string. The
 * two-pass offset lookup handles daylight saving changes. Nonexistent local
 * times are rejected by the round-trip check.
 */
export function dateTimeLocalToIso(
  value: string,
  timeZone: string,
): string | null {
  if (!isValidDateTimeLocal(value)) {
    return null;
  }

  const match = DATE_TIME_LOCAL_RE.exec(value);
  if (!match) {
    return null;
  }

  const [, year, month, day, hour, minute] = match.map(Number);
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute);

  try {
    const firstGuess = wallAsUtc - zonedOffsetMs(new Date(wallAsUtc), timeZone);
    const utc = wallAsUtc - zonedOffsetMs(new Date(firstGuess), timeZone);
    const result = new Date(utc);

    if (toDateTimeLocal(result, timeZone) !== value) {
      return null;
    }
    return result.toISOString();
  } catch {
    return null;
  }
}

export function isArchivedReservationStatus(status: ReservationStatus): boolean {
  return status === "cancelled" || status === "no_show";
}

export function isActiveReservationStatus(status: ReservationStatus): boolean {
  return (ACTIVE_RESERVATION_STATUSES as readonly ReservationStatus[]).includes(
    status,
  );
}

type ReservationTiming = Pick<
  ReservationRow,
  "reserved_at" | "duration_minutes" | "status"
>;

export function reservationEndsAt(reservation: ReservationTiming): number | null {
  const start = Date.parse(reservation.reserved_at);
  if (!Number.isFinite(start)) {
    return null;
  }
  return start + reservation.duration_minutes * 60_000;
}

/** Archived bookings are treated as past even if a future time was retained. */
export function isPastReservation(
  reservation: ReservationTiming,
  now: Date = new Date(),
): boolean {
  if (isArchivedReservationStatus(reservation.status)) {
    return true;
  }
  const end = reservationEndsAt(reservation);
  return end !== null && end <= now.getTime();
}

/** Deletes are limited to archived bookings whose scheduled time has ended. */
export function canDeleteReservation(
  reservation: ReservationTiming,
  now: Date = new Date(),
): boolean {
  const end = reservationEndsAt(reservation);
  return (
    isArchivedReservationStatus(reservation.status) &&
    end !== null &&
    end <= now.getTime()
  );
}

export function tableHasEnoughSeats(seats: number, partySize: number): boolean {
  return Number.isFinite(seats) && Number.isFinite(partySize) && seats >= partySize;
}

type ReservationInterval = {
  tableId: string | null;
  startMs: number;
  endMs: number;
  status: ReservationStatus;
};

function reservationInterval(input: {
  tableId?: string | null;
  table_id?: string | null;
  reservedAt?: string;
  reserved_at?: string;
  durationMinutes?: number;
  duration_minutes?: number;
  status: ReservationStatus;
}): ReservationInterval | null {
  const tableId = input.tableId ?? input.table_id ?? null;
  const reservedAt = input.reservedAt ?? input.reserved_at ?? "";
  const durationMinutes = input.durationMinutes ?? input.duration_minutes ?? 0;
  const startMs = Date.parse(reservedAt);
  if (
    !tableId ||
    !Number.isFinite(startMs) ||
    !Number.isFinite(durationMinutes) ||
    durationMinutes <= 0
  ) {
    return null;
  }
  return {
    tableId,
    startMs,
    endMs: startMs + durationMinutes * 60_000,
    status: input.status,
  };
}

/** Half-open intervals: a booking ending at 20:00 does not block one at 20:00. */
export function reservationTimesOverlap(
  candidate: Parameters<typeof reservationInterval>[0],
  existing: Parameters<typeof reservationInterval>[0],
): boolean {
  if (
    isArchivedReservationStatus(candidate.status) ||
    isArchivedReservationStatus(existing.status)
  ) {
    return false;
  }
  const first = reservationInterval(candidate);
  const second = reservationInterval(existing);
  if (!first || !second || first.tableId !== second.tableId) {
    return false;
  }
  return first.startMs < second.endMs && second.startMs < first.endMs;
}

export function hasReservationConflict<
  T extends {
    id?: string;
    table_id: string | null;
    reserved_at: string;
    duration_minutes: number;
    status: ReservationStatus;
  },
>(
  candidate: {
    tableId: string | null;
    reservedAt: string;
    durationMinutes: number;
    status: ReservationStatus;
  },
  existing: readonly T[],
  excludeId?: string,
): boolean {
  return existing.some(
    (row) => row.id !== excludeId && reservationTimesOverlap(candidate, row),
  );
}

export type ReservationInput = z.infer<typeof reservationSchema>;
export type ReservationStatusInput = z.infer<typeof reservationStatusSchema>;

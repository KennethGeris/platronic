import { z } from "zod";

export const PUBLIC_BOOKING_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BOOKING_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const BOOKING_TIME_PATTERN = /^(?:[01]\d|2[0-3]):(?:00|30)$/;

export function isValidBookingDate(value: string): boolean {
  if (!BOOKING_DATE_PATTERN.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const bookingDateSchema = z
  .string()
  .refine(isValidBookingDate, "Use a valid date");

export const bookingTimeSchema = z
  .string()
  .regex(BOOKING_TIME_PATTERN, "Use a 30-minute time");

const bookingLocationSchema = z.object({
  slug: z.string().regex(PUBLIC_BOOKING_SLUG_PATTERN),
  date: bookingDateSchema,
  party: z.coerce.number().int().min(1).max(20),
});

export const bookingAvailabilityQuerySchema = bookingLocationSchema;

export const publicBookingSchema = bookingLocationSchema.extend({
  requestId: z.string().uuid(),
  time: bookingTimeSchema,
  customerName: z.string().trim().min(1).max(120),
  customerPhone: z.string().trim().min(3).max(40),
  notes: z.string().trim().max(300).optional().default(""),
});

export type PublicBookingInput = z.infer<typeof publicBookingSchema>;

export const bookingSlotSchema = z.object({
  time: bookingTimeSchema,
  available: z.boolean(),
});

export type BookingSlot = z.infer<typeof bookingSlotSchema>;

export const openingHourRangeSchema = z.object({
  open: bookingTimeSchema,
  close: bookingTimeSchema,
});

export const bookingAvailabilitySchema = z.object({
  ok: z.literal(true),
  date: bookingDateSchema,
  timezone: z.string().min(1),
  // Older RPC deployments omit these; defaults keep the rollout compatible.
  isClosed: z.boolean().default(false),
  closedReason: z.string().trim().max(80).nullish().default(null),
  hours: z.array(openingHourRangeSchema).default([]),
  slots: z.array(bookingSlotSchema),
});

export type BookingAvailability = z.infer<typeof bookingAvailabilitySchema>;

export const bookingConfirmationSchema = z.object({
  id: z.string().uuid(),
  reference: z.string().min(4),
  date: bookingDateSchema,
  time: bookingTimeSchema,
  party: z.number().int().min(1),
  tableLabel: z.string().min(1),
  restaurantName: z.string().min(1),
  status: z.string().min(1),
});

export type BookingConfirmation = z.infer<typeof bookingConfirmationSchema>;

export const BOOKING_ERROR_CODES = [
  "forbidden",
  "invalidInput",
  "invalidSlot",
  "invalidDate",
  "closedDate",
  "restaurantUnavailable",
  "slotUnavailable",
  "rateLimited",
  "generic",
] as const;

export type BookingErrorCode = (typeof BOOKING_ERROR_CODES)[number];

export const createBookingResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    replayed: z.boolean(),
    booking: bookingConfirmationSchema,
  }),
  z.object({
    ok: z.literal(false),
    error: z.enum(BOOKING_ERROR_CODES),
  }),
]);

export type CreateBookingResult = z.infer<typeof createBookingResultSchema>;

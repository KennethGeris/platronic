import { z } from "zod";
import { bookingDateSchema, bookingTimeSchema } from "@/lib/bookings/schemas";
import { WEEKDAYS, timeToMinutes, type Weekday } from "./schedule";

export const openingHourSchema = z
  .object({
    weekday: z.coerce
      .number()
      .int()
      .min(0)
      .max(6)
      .transform((value) => value as Weekday),
    openTime: bookingTimeSchema,
    closeTime: bookingTimeSchema,
    isClosed: z.boolean(),
  })
  .refine(
    (hour) =>
      hour.isClosed ||
      timeToMinutes(hour.closeTime) > timeToMinutes(hour.openTime),
    "Closing time must be after opening time",
  );

export const weeklyHoursSchema = z
  .array(openingHourSchema)
  .length(7)
  .refine(
    (hours) => new Set(hours.map((hour) => hour.weekday)).size === 7,
    "Each weekday needs one row",
  );

export const closureInputSchema = z.object({
  closedOn: bookingDateSchema,
  reason: z.string().trim().max(80).default(""),
});

export type ClosureInput = z.infer<typeof closureInputSchema>;

/** Form fields are named `openTime-0`, `closed-2`, etc. */
export function parseWeeklyHoursForm(formData: FormData) {
  return weeklyHoursSchema.safeParse(
    WEEKDAYS.map(({ value }) => ({
      weekday: value,
      openTime: formData.get(`openTime-${value}`),
      closeTime: formData.get(`closeTime-${value}`),
      isClosed: formData.get(`closed-${value}`) === "on",
    })),
  );
}

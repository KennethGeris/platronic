import { z } from "zod";
import { bookingDateSchema, bookingTimeSchema } from "@/lib/bookings/schemas";
import {
  WEEKDAYS,
  timeToMinutes,
  type Weekday,
  type WeeklyHourInput,
} from "./schedule";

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

export const MAX_CLOSURE_DAYS = 30;

export const closureInputSchema = z
  .object({
    startsOn: bookingDateSchema,
    endsOn: bookingDateSchema,
    reason: z.string().trim().max(80).default(""),
  })
  .refine(
    (closure) => closure.endsOn >= closure.startsOn,
    "End date must be on or after start date",
  )
  .refine((closure) => {
    // Both values are validated `YYYY-MM-DD`, so UTC parsing is unambiguous.
    const inclusiveDays =
      (Date.parse(`${closure.endsOn}T00:00:00Z`) -
        Date.parse(`${closure.startsOn}T00:00:00Z`)) /
        86_400_000 +
      1;
    return inclusiveDays <= MAX_CLOSURE_DAYS;
  }, `A closure cannot span more than ${MAX_CLOSURE_DAYS} days`);

export type ClosureInput = z.infer<typeof closureInputSchema>;

/** Raw closure fields so a failed save can repopulate the form. */
export type ClosureFormValues = {
  startsOn: string;
  endsOn: string;
  reason: string;
};

export function closureFormValues(formData: FormData): ClosureFormValues {
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };

  return {
    startsOn: text("startsOn"),
    endsOn: text("endsOn"),
    reason: text("reason"),
  };
}

/** Raw weekly fields so a failed save does not erase every edited day. */
export function weeklyHoursFormValues(formData: FormData): WeeklyHourInput[] {
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };

  return WEEKDAYS.map(({ value }) => ({
    weekday: value,
    openTime: text(`openTime-${value}`),
    closeTime: text(`closeTime-${value}`),
    isClosed: formData.get(`closed-${value}`) === "on",
  }));
}

/** Form fields are named `openTime-0`, `closed-2`, etc. */
export function parseWeeklyHoursForm(formData: FormData) {
  return weeklyHoursSchema.safeParse(weeklyHoursFormValues(formData));
}

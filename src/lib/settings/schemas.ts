import { z } from "zod";
import { slugify } from "@/lib/slug";

export const CANADIAN_TIMEZONES = [
  "America/St_Johns",
  "America/Halifax",
  "America/Toronto",
  "America/Winnipeg",
  "America/Edmonton",
  "America/Vancouver",
] as const;

export const settingsSchema = z.object({
  name: z.string().trim().min(2, "Name is too short").max(80),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .transform(slugify)
    .pipe(z.string().min(1).max(48).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  timezone: z.enum(CANADIAN_TIMEZONES),
  defaultLocale: z.enum(["en", "fr"]),
  address: z.string().trim().max(200).default(""),
  phone: z.string().trim().max(30).default(""),
  isPublished: z.boolean(),
  currency: z.literal("CAD"),
});

export type RestaurantSettingsInput = z.infer<typeof settingsSchema>;

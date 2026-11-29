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

/** The UI accepts a percentage; the database stores basis points. */
const taxRatePercent = z
  .string()
  .trim()
  .refine((value) => /^\d+(?:\.\d{1,2})?$/.test(value), "Invalid tax rate")
  .transform((value) => Math.round(Number(value) * 100))
  .refine((bps) => bps >= 0 && bps <= 3000, "Tax rate out of range");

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
  defaultTaxRateBps: taxRatePercent,
});

export type RestaurantSettingsInput = z.infer<typeof settingsSchema>;

/**
 * Raw submitted values, kept so a validation error can repopulate the form.
 * Parsed values are not suitable: the slug and tax rate are normalized before
 * the schema sees them, which would silently change what the user typed.
 */
export type SettingsFormValues = {
  name: string;
  slug: string;
  timezone: string;
  defaultLocale: string;
  address: string;
  phone: string;
  isPublished: boolean;
  defaultTaxRatePercent: string;
};

export function settingsFormValues(formData: FormData): SettingsFormValues {
  const text = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };

  return {
    name: text("name"),
    slug: text("slug"),
    timezone: text("timezone"),
    defaultLocale: text("defaultLocale"),
    address: text("address"),
    phone: text("phone"),
    isPublished: formData.get("isPublished") === "on",
    defaultTaxRatePercent: text("defaultTaxRatePercent") || "5",
  };
}

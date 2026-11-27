import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";

const localizedName = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(80);

/** French names are optional; the English name is used when they are blank. */
const optionalLocalizedName = () => z.string().trim().max(80).default("");

export const categorySchema = z
  .object({
    nameEn: localizedName("English name"),
    nameFr: optionalLocalizedName(),
    sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  })
  .transform((value) => ({
    ...value,
    nameFr: value.nameFr || value.nameEn,
  }));

const optionalCategoryId = z
  .union([z.string().uuid(), z.literal("")])
  .transform((value) => value || null);

const priceCents = z
  .string()
  .trim()
  .refine((value) => parseAmountToCents(value) !== null, "Invalid price")
  .transform((value) => parseAmountToCents(value) as number);

export const menuItemSchema = z
  .object({
    categoryId: optionalCategoryId,
    nameEn: localizedName("English name"),
    nameFr: optionalLocalizedName(),
    descriptionEn: z.string().trim().max(500).default(""),
    descriptionFr: z.string().trim().max(500).default(""),
    priceCents,
    taxRateBps: z.coerce.number().int().min(0).max(3000).default(500),
    sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
    isAvailable: z.boolean(),
  })
  .transform((value) => ({
    ...value,
    nameFr: value.nameFr || value.nameEn,
    descriptionFr: value.descriptionFr || value.descriptionEn,
  }));

export const menuIdSchema = z.string().uuid();

/** Price deltas may be negative (discounts) or positive (add-ons). */
function parseSignedAmountToCents(input: string): number | null {
  const trimmed = input.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^[+-]?\d+(\.\d{0,2})?$/.test(trimmed)) {
    return null;
  }
  const negative = trimmed.startsWith("-");
  const unsigned = trimmed.replace(/^[+-]/, "");
  const cents = parseAmountToCents(unsigned);
  return cents === null ? null : negative ? -cents : cents;
}

const priceDeltaCents = z
  .string()
  .trim()
  .refine((value) => parseSignedAmountToCents(value) !== null, "Invalid price delta")
  .transform((value) => parseSignedAmountToCents(value) as number)
  .refine(
    (value) => value >= -1_000_000 && value <= 1_000_000,
    "Price delta out of range",
  );

export const modifierSchema = z
  .object({
    nameEn: localizedName("English name"),
    nameFr: optionalLocalizedName(),
    priceDeltaCents,
  })
  .transform((value) => ({
    ...value,
    nameFr: value.nameFr || value.nameEn,
  }));

export type CategoryInput = z.infer<typeof categorySchema>;
export type MenuItemInput = z.infer<typeof menuItemSchema>;
export type MenuModifierInput = z.infer<typeof modifierSchema>;

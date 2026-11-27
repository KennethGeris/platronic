import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";

const localizedName = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(80);

export const categorySchema = z.object({
  nameEn: localizedName("English name"),
  nameFr: localizedName("French name"),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

const optionalCategoryId = z
  .union([z.string().uuid(), z.literal("")])
  .transform((value) => value || null);

const priceCents = z
  .string()
  .trim()
  .refine((value) => parseAmountToCents(value) !== null, "Invalid price")
  .transform((value) => parseAmountToCents(value) as number);

export const menuItemSchema = z.object({
  categoryId: optionalCategoryId,
  nameEn: localizedName("English name"),
  nameFr: localizedName("French name"),
  descriptionEn: z.string().trim().max(500).default(""),
  descriptionFr: z.string().trim().max(500).default(""),
  priceCents,
  taxRateBps: z.coerce.number().int().min(0).max(3000).default(500),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isAvailable: z.boolean(),
});

export const menuIdSchema = z.string().uuid();

export type CategoryInput = z.infer<typeof categorySchema>;
export type MenuItemInput = z.infer<typeof menuItemSchema>;

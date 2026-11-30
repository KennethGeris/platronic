import { z } from "zod";
import { parseQuantity } from "@/lib/inventory/schemas";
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

/** Blank means inherit the restaurant default; a value is basis points. */
const optionalTaxRateBps = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || /^\d+(?:\.\d{1,2})?$/.test(value),
    "Invalid tax rate",
  )
  .transform((value) =>
    value === "" ? null : Math.round(Number(value) * 100),
  )
  .refine(
    (bps) => bps === null || (bps >= 0 && bps <= 3000),
    "Tax rate out of range",
  );

export const menuItemSchema = z
  .object({
    categoryId: optionalCategoryId,
    nameEn: localizedName("English name"),
    nameFr: optionalLocalizedName(),
    descriptionEn: z.string().trim().max(500).default(""),
    descriptionFr: z.string().trim().max(500).default(""),
    priceCents,
    taxRateBps: optionalTaxRateBps,
    sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
    isAvailable: z.boolean(),
  })
  .transform((value) => ({
    ...value,
    nameFr: value.nameFr || value.nameEn,
    descriptionFr: value.descriptionFr || value.descriptionEn,
  }));

export const menuIdSchema = z.string().uuid();

/** Raw submitted strings so validation errors can repopulate a menu form. */
export type MenuFormValues = {
  nameEn: string;
  nameFr: string;
  sortOrder: string;
  categoryId: string;
  descriptionEn: string;
  descriptionFr: string;
  price: string;
  taxRatePercent: string;
  isAvailable: boolean;
};

export function menuFormValues(formData: FormData): MenuFormValues {
  const text = (key: string, fallback = "") => {
    const value = formData.get(key);
    return typeof value === "string" ? value : fallback;
  };

  return {
    nameEn: text("nameEn"),
    nameFr: text("nameFr"),
    sortOrder: text("sortOrder", "0"),
    categoryId: text("categoryId"),
    descriptionEn: text("descriptionEn"),
    descriptionFr: text("descriptionFr"),
    price: text("price"),
    taxRatePercent: text("taxRatePercent"),
    isAvailable: formData.get("isAvailable") === "on",
  };
}

export type MenuModifierFormValues = {
  nameEn: string;
  nameFr: string;
  priceDelta: string;
  removeDelta: string;
  isDefault: boolean;
};

export function menuModifierFormValues(
  formData: FormData,
): MenuModifierFormValues {
  const text = (key: string, fallback = "") => {
    const value = formData.get(key);
    return typeof value === "string" ? value : fallback;
  };

  return {
    nameEn: text("nameEn"),
    nameFr: text("nameFr"),
    priceDelta: text("priceDelta", "0"),
    removeDelta: text("removeDelta", "0"),
    isDefault: formData.get("isDefault") === "on",
  };
}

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

/** Default-on choices start included; opting out applies this non-positive delta. */
const removeDeltaCents = z
  .string()
  .trim()
  .refine(
    (value) => parseSignedAmountToCents(value) !== null,
    "Invalid removal price",
  )
  .transform((value) => parseSignedAmountToCents(value) as number)
  .refine(
    (value) => value >= -1_000_000 && value <= 1_000_000,
    "Removal price out of range",
  );

export const modifierSchema = z
  .object({
    nameEn: localizedName("English name"),
    nameFr: optionalLocalizedName(),
    priceDeltaCents,
    removeDeltaCents,
    isDefault: z.boolean(),
  })
  .transform((value) => ({
    ...value,
    nameFr: value.nameFr || value.nameEn,
    // A default-on modifier is part of the base price. Only opting out changes it.
    priceDeltaCents: value.isDefault ? 0 : value.priceDeltaCents,
    removeDeltaCents: value.isDefault ? value.removeDeltaCents : 0,
  }))
  .refine((value) => !value.isDefault || value.removeDeltaCents <= 0, {
    path: ["removeDeltaCents"],
    message: "Removal price must be zero or negative",
  });

/** One linked inventory item and how much of it a menu parent consumes. */
export const ingredientLinkSchema = z
  .object({
    parentId: menuIdSchema,
    inventoryItemId: menuIdSchema,
    quantityRequired: z
      .string()
      .refine((value) => {
        const quantity = parseQuantity(value);
        return quantity !== null && quantity > 0;
      }, "Quantity must be greater than zero")
      .transform((value) => parseQuantity(value) as number),
    isCore: z.boolean(),
  })
  .refine((value) => value.quantityRequired <= 100000, {
    path: ["quantityRequired"],
    message: "Quantity out of range",
  });

export type CategoryInput = z.infer<typeof categorySchema>;
export type MenuItemInput = z.infer<typeof menuItemSchema>;
export type MenuModifierInput = z.infer<typeof modifierSchema>;
export type IngredientLinkInput = z.infer<typeof ingredientLinkSchema>;

export function ingredientLinkFormValues(formData: FormData): {
  parentId: string;
  inventoryItemId: string;
  quantityRequired: string;
  isCore: boolean;
} {
  const text = (key: string, fallback = "") => {
    const value = formData.get(key);
    return typeof value === "string" ? value : fallback;
  };
  return {
    parentId: text("parentId"),
    inventoryItemId: text("inventoryItemId"),
    quantityRequired: text("quantityRequired", "1"),
    isCore: text("isCore") === "true",
  };
}

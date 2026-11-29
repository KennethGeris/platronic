import { z } from "zod";

/** Parse a decimal quantity such as "12", "12.5", or "12,5". */
export function parseQuantity(input: unknown): number | null {
  const raw =
    typeof input === "number"
      ? input.toString()
      : typeof input === "string"
        ? input.trim().replace(/\s/g, "").replace(",", ".")
        : "";

  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return null;
  }

  const value = Number(raw);
  return Number.isFinite(value) && value <= 100000 ? value : null;
}

const quantityField = z
  .string()
  .refine((value) => parseQuantity(value) !== null, "Invalid quantity")
  .transform((value) => parseQuantity(value) as number);

export const inventoryItemSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  unit: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .refine((value) => /[^\d\s.,]/.test(value), "Unit must include a label")
    .default("unit"),
  quantity: quantityField,
  lowStockThreshold: quantityField,
});

export const inventoryIdSchema = z.string().uuid();

export type InventoryItemInput = z.infer<typeof inventoryItemSchema>;

/** Raw submitted strings so validation errors can repopulate the form. */
export type InventoryFormValues = {
  name: string;
  unit: string;
  quantity: string;
  lowStockThreshold: string;
};

export function inventoryFormValues(formData: FormData): InventoryFormValues {
  const text = (key: string, fallback: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : fallback;
  };

  return {
    name: text("name", ""),
    unit: text("unit", "unit"),
    quantity: text("quantity", "0"),
    lowStockThreshold: text("lowStockThreshold", "0"),
  };
}

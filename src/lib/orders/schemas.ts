import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";

export const orderIdSchema = z.string().uuid();
export const orderTypeSchema = z.enum(["dine_in", "takeout"]);
export const clientCreatedAtSchema = z
  .union([z.string().datetime(), z.literal("")])
  .transform((value) => value || null);

const optionalId = z
  .union([z.string().uuid(), z.literal("")])
  .transform((value) => value || null);

export const itemQuantitySchema = z.coerce.number().int().min(0).max(99);

export const paymentSchema = z.object({
  orderId: orderIdSchema,
  amount: z
    .string()
    .trim()
    .refine((value) => {
      const cents = parseAmountToCents(value);
      return cents !== null && cents > 0;
    }, "Invalid amount")
    .transform((value) => parseAmountToCents(value) as number),
});

export const statusSchema = z.enum([
  "draft",
  "placed",
  "preparing",
  "ready",
  "served",
  "paid",
  "cancelled",
]);

export const qrOrderSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    tableToken: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/),
    orderId: orderIdSchema,
    items: z
      .array(
        z.object({
          menuItemId: orderIdSchema,
          quantity: z.number().int().min(1).max(99),
        }),
      )
      .min(1)
      .max(50),
    notes: z.string().trim().max(500).default(""),
    clientCreatedAt: z.string().datetime().optional(),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    for (const [index, item] of value.items.entries()) {
      if (seen.has(item.menuItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["items", index, "menuItemId"],
          message: "Duplicate menu item",
        });
      }
      seen.add(item.menuItemId);
    }
  });

export { optionalId };

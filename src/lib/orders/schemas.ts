import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";
import { MAX_MODIFIERS_PER_ITEM } from "./pricing";

export const orderIdSchema = z.string().uuid();
export const orderTypeSchema = z.enum(["dine_in", "takeout"]);
export const clientCreatedAtSchema = z
  .union([z.string().datetime(), z.literal("")])
  .transform((value) => value || null);

const optionalId = z
  .union([z.string().uuid(), z.literal("")])
  .transform((value) => value || null);

export const itemQuantitySchema = z.coerce.number().int().min(0).max(99);

/** Modifier IDs only; prices are always re-read from the tenant menu. */
export const modifierIdsSchema = z
  .array(orderIdSchema)
  .max(MAX_MODIFIERS_PER_ITEM)
  .default([]);

export const ORDER_ITEM_REF_SEPARATOR = "::";
const MODIFIER_REF_SEPARATOR = ORDER_ITEM_REF_SEPARATOR;

/**
 * Offline outbox payloads keep the existing `{ id, quantity }` shape. A queued
 * item encodes its modifier IDs into `id` so sync.ts can replay it unchanged;
 * the server decodes the reference before validating any ID.
 */
export function encodeOrderItemRef(
  menuItemId: string,
  modifierIds: readonly string[] = [],
): string {
  return modifierIds.length === 0
    ? menuItemId
    : `${menuItemId}${MODIFIER_REF_SEPARATOR}${modifierIds.join(",")}`;
}

export function decodeOrderItemRef(
  ref: string,
): { menuItemId: string; modifierIds: string[] } | null {
  const parts = ref.split(MODIFIER_REF_SEPARATOR);
  if (parts.length > 2) {
    return null;
  }

  const [menuItemId, encodedModifiers] = parts;
  if (!orderIdSchema.safeParse(menuItemId).success) {
    return null;
  }
  if (encodedModifiers === undefined || encodedModifiers === "") {
    return { menuItemId, modifierIds: [] };
  }

  const modifierIds = encodedModifiers.split(",");
  if (
    modifierIds.length > MAX_MODIFIERS_PER_ITEM ||
    new Set(modifierIds).size !== modifierIds.length ||
    modifierIds.some((id) => !orderIdSchema.safeParse(id).success)
  ) {
    return null;
  }
  return { menuItemId, modifierIds };
}

/** Query parameters for the anonymous modifier lookup used by the QR page. */
export const publicMenuQuerySchema = z.object({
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
});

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
          // Optional so older QR clients keep working unchanged.
          modifierIds: modifierIdsSchema,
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

      const seenModifiers = new Set<string>();
      for (const [modifierIndex, modifierId] of item.modifierIds.entries()) {
        if (seenModifiers.has(modifierId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["items", index, "modifierIds", modifierIndex],
            message: "Duplicate modifier",
          });
        }
        seenModifiers.add(modifierId);
      }
    }
  });

export { optionalId };

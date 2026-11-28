import { z } from "zod";
import { parseAmountToCents } from "@/lib/money";
import { MAX_MODIFIERS_PER_ITEM } from "./pricing";
import { MAX_TIP_CENTS } from "./tips";

export const orderIdSchema = z.string().uuid();
export const orderTypeSchema = z.enum(["dine_in", "takeout"]);
export const clientCreatedAtSchema = z
  .union([z.string().datetime(), z.literal("")])
  .transform((value) => value || null);

const optionalId = z
  .union([z.string().uuid(), z.literal("")])
  .transform((value) => value || null);

export const itemQuantitySchema = z.coerce.number().int().min(0).max(99);

/**
 * Modifier IDs only; prices are always re-read from the tenant menu.
 * `removedModifierIds` is explicit: an omitted default-on choice is kept, not removed.
 */
export const modifierIdsSchema = z
  .array(orderIdSchema)
  .max(MAX_MODIFIERS_PER_ITEM)
  .default([]);

/**
 * Optional guest details for clients that still collect contact information.
 * Table QR orders are assigned to the occupied table, so the in-restaurant
 * flow no longer asks for these fields. Lengths match migration 0009; the
 * phone check accepts common Canadian formats while still requiring a real
 * number of digits when a client does submit one.
 */
const guestNameSchema = z.string().trim().min(1).max(120);
const guestEmailSchema = z.string().trim().email().max(254);
const guestPhoneSchema = z
  .string()
  .trim()
  .min(3)
  .max(40)
  .regex(/^[+()\d\s.-]+$/)
  .refine((value) => {
    const digits = value.replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 15;
  });

export const ORDER_ITEM_REF_SEPARATOR = "::";
const MODIFIER_REF_SEPARATOR = ORDER_ITEM_REF_SEPARATOR;

/**
 * Offline outbox payloads keep the existing `{ id, quantity }` shape. A queued
 * item encodes selected and explicitly removed modifier IDs into `id` so sync.ts
 * can replay it unchanged; the server decodes the reference before validating
 * any ID. Two-part references from older clients remain valid.
 */
export function encodeOrderItemRef(
  menuItemId: string,
  modifierIds: readonly string[] = [],
  removedModifierIds: readonly string[] = [],
): string {
  if (modifierIds.length === 0 && removedModifierIds.length === 0) {
    return menuItemId;
  }
  if (removedModifierIds.length === 0) {
    return `${menuItemId}${MODIFIER_REF_SEPARATOR}${modifierIds.join(",")}`;
  }
  return `${menuItemId}${MODIFIER_REF_SEPARATOR}${modifierIds.join(",")}${MODIFIER_REF_SEPARATOR}${removedModifierIds.join(",")}`;
}

function parseEncodedModifierIds(value: string): string[] | null {
  if (!value) {
    return [];
  }
  const ids = value.split(",");
  if (
    ids.length > MAX_MODIFIERS_PER_ITEM ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !orderIdSchema.safeParse(id).success)
  ) {
    return null;
  }
  return ids;
}

export function decodeOrderItemRef(ref: string): {
  menuItemId: string;
  modifierIds: string[];
  removedModifierIds: string[];
} | null {
  const parts = ref.split(MODIFIER_REF_SEPARATOR);
  if (parts.length > 3) {
    return null;
  }

  const [menuItemId, encodedModifiers = "", encodedRemoved = ""] = parts;
  if (!orderIdSchema.safeParse(menuItemId).success) {
    return null;
  }

  const modifierIds = parseEncodedModifierIds(encodedModifiers);
  const removedModifierIds = parseEncodedModifierIds(encodedRemoved);
  if (!modifierIds || !removedModifierIds) {
    return null;
  }
  if (
    modifierIds.length + removedModifierIds.length > MAX_MODIFIERS_PER_ITEM ||
    removedModifierIds.some((id) => modifierIds.includes(id))
  ) {
    return null;
  }
  return { menuItemId, modifierIds, removedModifierIds };
}

const publicSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const publicTableTokenSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

/**
 * Query parameters for the anonymous modifier lookup. The takeout page has no
 * table token; the QR page must send one so the tenant and table are proven
 * before any menu data is returned.
 */
export const publicMenuQuerySchema = z
  .object({
    slug: publicSlugSchema,
    scope: z.enum(["qr", "online"]).default("qr"),
    tableToken: publicTableTokenSchema.optional(),
  })
  .superRefine((value, context) => {
    if (value.scope === "qr" && !value.tableToken) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tableToken"],
        message: "A table token is required for QR menus",
      });
    }
    if (value.scope === "online" && value.tableToken) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tableToken"],
        message: "Takeout menus do not use a table token",
      });
    }
  });

/** Caller-generated idempotency id; absent values are generated server-side. */
export const paymentIdSchema = z.preprocess(
  (value) => (typeof value === "string" && value ? value : undefined),
  orderIdSchema.optional(),
);

export const counterPaymentMethodSchema = z.enum(["cash", "interac"]);

export const paymentSchema = z.object({
  orderId: orderIdSchema,
  paymentId: paymentIdSchema,
  method: counterPaymentMethodSchema.default("cash"),
  amount: z
    .string()
    .trim()
    .refine((value) => {
      const cents = parseAmountToCents(value);
      return cents !== null && cents > 0;
    }, "Invalid amount")
    .transform((value) => parseAmountToCents(value) as number),
});

/**
 * Generic staff status buttons never mark an order paid. Payment status is
 * authority-bearing and only changes through the payment-recording action
 * after completed tender has been stored.
 */
export const staffOrderStatusSchema = z.enum([
  "draft",
  "placed",
  "preparing",
  "ready",
  "served",
  "cancelled",
]);

type PublicOrderItemInput = {
  menuItemId: string;
  modifierIds: string[];
  removedModifierIds: string[];
};

function refinePublicOrderItems(
  value: { items: PublicOrderItemInput[] },
  ctx: z.RefinementCtx,
) {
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

    for (const [modifierIndex, modifierId] of item.removedModifierIds.entries()) {
      if (seenModifiers.has(modifierId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["items", index, "removedModifierIds", modifierIndex],
          message: "Modifier cannot be both selected and removed",
        });
      }
      seenModifiers.add(modifierId);
    }

    if (
      item.modifierIds.length + item.removedModifierIds.length >
      MAX_MODIFIERS_PER_ITEM
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items", index],
        message: "Too many modifiers",
      });
    }
  }
}

/**
 * An optional tip choice. Flat amounts are parsed server-side; the browser
 * never sends a precomputed tip or total. Percent tips are applied to the
 * server-priced pre-tax subtotal.
 */
export const tipSchema = z
  .union([
    z.object({ mode: z.literal("none") }),
    z.object({
      mode: z.literal("percent"),
      percent: z.number().int().min(1).max(30),
    }),
    z
      .object({
        mode: z.literal("flat"),
        amount: z.string().trim().refine((value) => {
          const cents = parseAmountToCents(value);
          return cents !== null && cents > 0 && cents <= MAX_TIP_CENTS;
        }, "Invalid tip amount"),
      })
      .transform((value) => ({
        mode: "flat" as const,
        amountCents: parseAmountToCents(value.amount) as number,
      })),
  ])
  .default({ mode: "none" });

const publicOrderBase = {
  slug: publicSlugSchema,
  orderId: orderIdSchema,
  items: z
    .array(
      z.object({
        menuItemId: orderIdSchema,
        quantity: z.number().int().min(1).max(99),
        // Optional so older clients keep working unchanged.
        modifierIds: modifierIdsSchema,
        removedModifierIds: modifierIdsSchema,
      }),
    )
    .min(1)
    .max(50),
  notes: z.string().trim().max(500).default(""),
  tip: tipSchema,
  clientCreatedAt: z.string().datetime().optional(),
};

/**
 * QR tickets belong to the table in the scanned token. Contact details are
 * optional only for older clients; the current QR page never collects them.
 */
export const qrOrderSchema = z
  .object({
    ...publicOrderBase,
    // Older QR clients omit the discriminator; normalization sets it too, but
    // the default keeps direct schema consumers backward compatible.
    orderType: z.literal("qr").default("qr"),
    tableToken: publicTableTokenSchema,
    customerName: guestNameSchema.nullable().optional(),
    customerEmail: guestEmailSchema.nullable().optional(),
    customerPhone: guestPhoneSchema.nullable().optional(),
  })
  .superRefine(refinePublicOrderItems);

/**
 * Takeout tickets have no table at all. Contact details are required because
 * the restaurant has no seated guest to associate with the order.
 */
export const onlineOrderSchema = z
  .object({
    ...publicOrderBase,
    orderType: z.literal("takeout"),
    tableToken: z.undefined().optional(),
    customerName: guestNameSchema,
    customerEmail: guestEmailSchema,
    customerPhone: guestPhoneSchema,
  })
  .superRefine(refinePublicOrderItems);

export const publicOrderSchema = z.union([onlineOrderSchema, qrOrderSchema]);

/** Older QR clients omit `orderType`; a table token is enough to classify them. */
export function normalizePublicOrderBody(body: unknown): unknown {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return body;
  }
  const record = body as Record<string, unknown>;
  if ("orderType" in record || typeof record.tableToken !== "string") {
    return body;
  }
  return { ...record, orderType: "qr" };
}

export { optionalId };

import type { ServerMenuModifier } from "./types";

export const MAX_MODIFIERS_PER_ITEM = 20;

export type OrderPricingLine = {
  unitPriceCents: number;
  taxRateBps: number;
  quantity: number;
  /** Server-calculated sum of the selected modifiers' deltas. Optional for existing callers. */
  modifierDeltaCents?: number;
};

/** Sum integer cent deltas. Rejects non-integers before they reach the database. */
export function sumModifierDeltaCents(
  modifiers: readonly { priceDeltaCents: number }[],
): number {
  let total = 0;
  for (const modifier of modifiers) {
    if (!Number.isInteger(modifier.priceDeltaCents)) {
      throw new Error("Modifier price delta must be an integer number of cents");
    }
    total += modifier.priceDeltaCents;
  }
  if (!Number.isInteger(total)) {
    throw new Error("Modifier price delta overflow");
  }
  return total;
}

/** Base menu price plus the server-fetched modifier deltas. */
export function effectiveUnitPriceCents(
  unitPriceCents: number,
  modifierDeltaCents = 0,
): number {
  const priceCents = unitPriceCents + modifierDeltaCents;
  if (
    !Number.isInteger(unitPriceCents) ||
    !Number.isInteger(modifierDeltaCents) ||
    !Number.isInteger(priceCents) ||
    priceCents < 0
  ) {
    throw new Error("Invalid unit price");
  }
  return priceCents;
}

/**
 * Server-side totals. Prices, tax rates, and modifier deltas always come from
 * the tenant's menu, never from the order form.
 */
export function calculateOrderTotals(lines: OrderPricingLine[]): {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
} {
  let subtotalCents = 0;
  let taxCents = 0;

  for (const line of lines) {
    const unitPriceCents = effectiveUnitPriceCents(
      line.unitPriceCents,
      line.modifierDeltaCents ?? 0,
    );
    const lineTotal = unitPriceCents * line.quantity;
    subtotalCents += lineTotal;
    taxCents += Math.round((lineTotal * line.taxRateBps) / 10_000);
  }

  return {
    subtotalCents,
    taxCents,
    totalCents: subtotalCents + taxCents,
  };
}

export type ModifierResolution =
  | {
      ok: true;
      modifiers: ServerMenuModifier[];
      deltaCents: number;
    }
  | { ok: false; reason: "invalidModifier" };

/**
 * Pure check applied after fetching modifiers by tenant + menu item. A client
 * may only reference active rows belonging to that exact tenant and item;
 * unknown, inactive, cross-tenant, duplicated, or foreign-item IDs are refused.
 */
export function resolveModifierSelections(
  requestedIds: readonly string[],
  available: readonly ServerMenuModifier[],
  tenantId: string,
  menuItemId: string,
): ModifierResolution {
  if (
    requestedIds.length > MAX_MODIFIERS_PER_ITEM ||
    new Set(requestedIds).size !== requestedIds.length
  ) {
    return { ok: false, reason: "invalidModifier" };
  }

  const byId = new Map(available.map((modifier) => [modifier.id, modifier]));
  const modifiers: ServerMenuModifier[] = [];

  for (const id of requestedIds) {
    const modifier = byId.get(id);
    if (
      !modifier ||
      !modifier.is_active ||
      modifier.restaurant_id !== tenantId ||
      modifier.menu_item_id !== menuItemId ||
      !Number.isInteger(modifier.price_delta_cents)
    ) {
      return { ok: false, reason: "invalidModifier" };
    }
    modifiers.push(modifier);
  }

  return {
    ok: true,
    modifiers,
    deltaCents: sumModifierDeltaCents(
      modifiers.map((modifier) => ({ priceDeltaCents: modifier.price_delta_cents })),
    ),
  };
}

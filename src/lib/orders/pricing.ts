import { calculateTipCents, type TipSelection } from "./tips";
import type { ResolvedModifier, ServerMenuModifier } from "./types";

export const MAX_MODIFIERS_PER_ITEM = 20;

export type OrderPricingLine = {
  unitPriceCents: number;
  taxRateBps: number;
  quantity: number;
  /** Server-calculated sum of the selected modifiers' deltas. Optional for existing callers. */
  modifierDeltaCents?: number;
};

/** An item override wins; a blank override inherits the restaurant setting. */
export function resolveTaxRateBps(
  itemRateBps: number | null | undefined,
  defaultRateBps: number,
): number {
  return itemRateBps ?? defaultRateBps;
}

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

/**
 * Payable total including an optional tip. The tip is calculated from the
 * server-priced subtotal; callers never supply a client-calculated amount.
 */
export function calculateOrderTotalsWithTip(
  lines: OrderPricingLine[],
  tip: TipSelection = { mode: "none" },
): {
  subtotalCents: number;
  taxCents: number;
  tipCents: number;
  totalCents: number;
} {
  const money = calculateOrderTotals(lines);
  const tipCents = calculateTipCents(money.subtotalCents, tip);
  return {
    ...money,
    tipCents,
    totalCents: money.totalCents + tipCents,
  };
}

/** Delta applied to a line for one modifier choice. */
export function appliedModifierDeltaCents(
  modifier: {
    isDefault: boolean;
    priceDeltaCents: number;
    removeDeltaCents: number;
  },
  selected: boolean,
): number {
  if (modifier.isDefault) {
    return selected ? 0 : modifier.removeDeltaCents;
  }
  return selected ? modifier.priceDeltaCents : 0;
}

export type ModifierResolution =
  | {
      ok: true;
      modifiers: ResolvedModifier[];
      deltaCents: number;
    }
  | { ok: false; reason: "invalidModifier" };

/**
 * Pure check applied after fetching modifiers by tenant + menu item. A client
 * may only reference active rows belonging to that exact tenant and item;
 * unknown, inactive, cross-tenant, duplicated, or foreign-item IDs are refused.
 *
 * Default-on modifiers are kept unless the client explicitly lists their ID in
 * `removedIds`. Omission is backward-compatible and never applies a discount,
 * so legacy clients cannot silently opt out of included ingredients. The
 * applied removal delta is resolved here from the tenant's server row and
 * snapshotted into the order.
 */
export function resolveModifierSelections(
  requestedIds: readonly string[],
  removedIds: readonly string[],
  available: readonly ServerMenuModifier[],
  tenantId: string,
  menuItemId: string,
): ModifierResolution {
  if (
    requestedIds.length + removedIds.length > MAX_MODIFIERS_PER_ITEM ||
    new Set(requestedIds).size !== requestedIds.length ||
    new Set(removedIds).size !== removedIds.length
  ) {
    return { ok: false, reason: "invalidModifier" };
  }

  const candidates = available.filter(
    (modifier) =>
      modifier.is_active &&
      modifier.restaurant_id === tenantId &&
      modifier.menu_item_id === menuItemId,
  );
  const byId = new Map(candidates.map((modifier) => [modifier.id, modifier]));
  const requested = new Set(requestedIds);
  const modifiers: ResolvedModifier[] = [];

  for (const id of requestedIds) {
    const modifier = byId.get(id);
    if (
      !modifier ||
      !Number.isInteger(modifier.price_delta_cents) ||
      !Number.isInteger(modifier.remove_delta_cents)
    ) {
      return { ok: false, reason: "invalidModifier" };
    }
    modifiers.push(resolveModifier(modifier, true));
  }

  for (const id of removedIds) {
    const modifier = byId.get(id);
    if (
      !modifier ||
      !modifier.is_default ||
      requested.has(id) ||
      !Number.isInteger(modifier.remove_delta_cents)
    ) {
      return { ok: false, reason: "invalidModifier" };
    }
    modifiers.push(resolveModifier(modifier, false));
  }

  // Kept defaults are snapshotted too: they carry a zero delta but belong on
  // the ticket so staff can see which included ingredients are present.
  const removed = new Set(removedIds);
  for (const modifier of candidates) {
    if (
      !modifier.is_default ||
      requested.has(modifier.id) ||
      removed.has(modifier.id)
    ) {
      continue;
    }
    if (!Number.isInteger(modifier.remove_delta_cents)) {
      return { ok: false, reason: "invalidModifier" };
    }
    modifiers.push(resolveModifier(modifier, true));
  }

  return {
    ok: true,
    modifiers,
    deltaCents: sumModifierDeltaCents(
      modifiers.map((modifier) => ({
        priceDeltaCents: modifier.appliedDeltaCents,
      })),
    ),
  };
}

function resolveModifier(
  modifier: ServerMenuModifier,
  selected: boolean,
): ResolvedModifier {
  const appliedDeltaCents = appliedModifierDeltaCents(
    {
      isDefault: modifier.is_default,
      priceDeltaCents: modifier.price_delta_cents,
      removeDeltaCents: modifier.remove_delta_cents,
    },
    selected,
  );
  if (!Number.isInteger(appliedDeltaCents)) {
    throw new Error("Modifier delta must be an integer number of cents");
  }
  return { ...modifier, appliedDeltaCents };
}

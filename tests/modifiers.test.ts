import { describe, expect, it } from "vitest";
import {
  effectiveSelectedIds,
  isModifierSelected,
  nextModifierSelectionCounts,
} from "@/lib/orders/modifier-selection";
import {
  calculateOrderTotals,
  effectiveUnitPriceCents,
  resolveModifierSelections,
  sumModifierDeltaCents,
} from "@/lib/orders/pricing";
import { decodeOrderItemRef, encodeOrderItemRef } from "@/lib/orders/schemas";
import type {
  PublicMenuModifier,
  ServerMenuModifier,
} from "@/lib/orders/types";

const TENANT = "11111111-1111-4111-8111-111111111111";
const OTHER_TENANT = "22222222-2222-4222-8222-222222222222";
const ITEM = "33333333-3333-4333-8333-333333333333";
const OTHER_ITEM = "44444444-4444-4444-8444-444444444444";
const ADDON = "55555555-5555-4555-8555-555555555555";
const DISCOUNT = "66666666-6666-4666-8666-666666666666";
const INACTIVE = "77777777-7777-4777-8777-777777777777";
const FOREIGN = "88888888-8888-4888-8888-888888888888";
const DEFAULT_ON = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function modifier(
  id: string,
  priceDeltaCents: number,
  overrides: Partial<ServerMenuModifier> = {},
): ServerMenuModifier {
  return {
    id,
    restaurant_id: TENANT,
    menu_item_id: ITEM,
    name_en: "Modifier",
    name_fr: "Modificateur",
    price_delta_cents: priceDeltaCents,
    is_default: false,
    remove_delta_cents: 0,
    is_active: true,
    ...overrides,
  };
}

const available = [
  modifier(ADDON, 250),
  modifier(DISCOUNT, -100),
  modifier(INACTIVE, 500, { is_active: false }),
  modifier(FOREIGN, 999, { restaurant_id: OTHER_TENANT }),
  modifier("99999999-9999-4999-8999-999999999999", 75, {
    menu_item_id: OTHER_ITEM,
  }),
];

const withDefaultOn = [
  ...available,
  modifier(DEFAULT_ON, 0, {
    name_en: "Bacon",
    is_default: true,
    remove_delta_cents: -100,
  }),
];

describe("modifier price deltas", () => {
  it("sums positive and negative integer cent deltas", () => {
    expect(sumModifierDeltaCents([{ priceDeltaCents: 250 }, { priceDeltaCents: -100 }])).toBe(150);
    expect(effectiveUnitPriceCents(1200, 150)).toBe(1350);
  });

  it("rejects non-integer deltas and negative final prices", () => {
    expect(() => sumModifierDeltaCents([{ priceDeltaCents: 1.5 }])).toThrow();
    expect(() => effectiveUnitPriceCents(100, -200)).toThrow();
  });
});

describe("resolveModifierSelections", () => {
  it("accepts active modifiers belonging to the tenant and menu item", () => {
    const result = resolveModifierSelections(
      [ADDON, DISCOUNT],
      [],
      available,
      TENANT,
      ITEM,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.modifiers.map((entry) => entry.id)).toEqual([ADDON, DISCOUNT]);
    expect(result.deltaCents).toBe(150);
  });

  it("rejects inactive, cross-tenant, and foreign-item IDs", () => {
    expect(
      resolveModifierSelections([INACTIVE], [], available, TENANT, ITEM).ok,
    ).toBe(false);
    expect(
      resolveModifierSelections([FOREIGN], [], available, TENANT, ITEM).ok,
    ).toBe(false);
    expect(
      resolveModifierSelections(
        ["99999999-9999-4999-8999-999999999999"],
        [],
        available,
        TENANT,
        ITEM,
      ).ok,
    ).toBe(false);
  });

  it("rejects unknown, duplicated, and wrong-tenant requests", () => {
    const unknown = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    expect(
      resolveModifierSelections([unknown], [], available, TENANT, ITEM).ok,
    ).toBe(false);
    expect(
      resolveModifierSelections([ADDON, ADDON], [], available, TENANT, ITEM).ok,
    ).toBe(false);
    expect(
      resolveModifierSelections([ADDON], [], available, OTHER_TENANT, ITEM).ok,
    ).toBe(false);
  });

  it("keeps an omitted default-on choice and snapshots it with zero delta", () => {
    const result = resolveModifierSelections([], [], withDefaultOn, TENANT, ITEM);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.modifiers.map((entry) => entry.id)).toEqual([DEFAULT_ON]);
    expect(result.modifiers[0]?.appliedDeltaCents).toBe(0);
    expect(result.deltaCents).toBe(0);
  });

  it("carries an explicit default opt-out through the encoded item reference", () => {
    const decoded = decodeOrderItemRef(
      encodeOrderItemRef(ITEM, [], [DEFAULT_ON]),
    );
    expect(decoded).toEqual({
      menuItemId: ITEM,
      modifierIds: [],
      removedModifierIds: [DEFAULT_ON],
    });
    if (!decoded) return;

    const result = resolveModifierSelections(
      decoded.modifierIds,
      decoded.removedModifierIds,
      withDefaultOn,
      TENANT,
      ITEM,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.deltaCents).toBe(-100);
    }
  });

  it("applies the removal delta only for an explicit default-on opt-out", () => {
    const result = resolveModifierSelections(
      [],
      [DEFAULT_ON],
      withDefaultOn,
      TENANT,
      ITEM,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.modifiers.map((entry) => entry.id)).toEqual([DEFAULT_ON]);
    expect(result.modifiers[0]?.appliedDeltaCents).toBe(-100);
    expect(result.deltaCents).toBe(-100);
  });

  it("rejects removing a non-default or already requested modifier", () => {
    expect(
      resolveModifierSelections([], [ADDON], withDefaultOn, TENANT, ITEM).ok,
    ).toBe(false);
    expect(
      resolveModifierSelections(
        [DEFAULT_ON],
        [DEFAULT_ON],
        withDefaultOn,
        TENANT,
        ITEM,
      ).ok,
    ).toBe(false);
  });

  it("combines a paid add-on with a default-on removal", () => {
    const result = resolveModifierSelections(
      [ADDON],
      [DEFAULT_ON],
      withDefaultOn,
      TENANT,
      ITEM,
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.deltaCents).toBe(150);
    expect(result.modifiers.map((entry) => entry.appliedDeltaCents)).toEqual([
      250, -100,
    ]);
  });
});

describe("server-side totals with modifiers", () => {
  it("recalculates subtotal, tax, and total from server deltas", () => {
    const totals = calculateOrderTotals([
      { unitPriceCents: 1000, modifierDeltaCents: 250, taxRateBps: 500, quantity: 2 },
      { unitPriceCents: 425, modifierDeltaCents: -100, taxRateBps: 500, quantity: 1 },
    ]);

    expect(totals).toEqual({
      subtotalCents: 2825,
      taxCents: 141,
      totalCents: 2966,
    });
  });

  it("ignores modifier deltas supplied as zero for legacy callers", () => {
    expect(
      calculateOrderTotals([
        { unitPriceCents: 1000, taxRateBps: 500, quantity: 2 },
      ]),
    ).toEqual({ subtotalCents: 2000, taxCents: 100, totalCents: 2100 });
  });
});

describe("client modifier selection helpers", () => {
  const toPublic = (modifier: ServerMenuModifier): PublicMenuModifier => ({
    id: modifier.id,
    menuItemId: modifier.menu_item_id,
    nameEn: modifier.name_en,
    nameFr: modifier.name_fr,
    priceDeltaCents: modifier.price_delta_cents,
    isDefault: modifier.is_default,
    removeDeltaCents: modifier.remove_delta_cents,
  });
  const defaults = [modifier(DEFAULT_ON, 0, { is_default: true }), modifier(ADDON, 250)].map(
    toPublic,
  );

  it("treats omitted defaults as checked and explicit removals as unchecked", () => {
    expect(isModifierSelected(defaults[0]!, [], [])).toBe(true);
    expect(isModifierSelected(defaults[0]!, [], [DEFAULT_ON])).toBe(false);
    expect(
      effectiveSelectedIds(defaults, [], [DEFAULT_ON]),
    ).toEqual([]);
  });

  it("applies the cap equally to add-ons and default removals", () => {
    expect(
      nextModifierSelectionCounts(defaults, [], [], defaults[0]!),
    ).toEqual({ selectedCount: 0, removedCount: 1 });
    expect(
      nextModifierSelectionCounts(defaults, [], [], defaults[1]!),
    ).toEqual({ selectedCount: 2, removedCount: 0 });
  });
});

import { describe, expect, it } from "vitest";
import {
  calculateOrderTotals,
  calculateOrderTotalsWithTip,
  resolveTaxRateBps,
} from "@/lib/orders/pricing";
import { canTransitionOrder, nextOrderStatuses } from "@/lib/orders/permissions";
import {
  decodeOrderItemRef,
  encodeOrderItemRef,
  normalizePublicOrderBody,
  onlineOrderSchema,
  publicMenuQuerySchema,
  qrOrderSchema,
  tipSchema,
} from "@/lib/orders/schemas";

describe("calculateOrderTotals", () => {
  it("computes subtotal, tax, and total from server-side prices", () => {
    const totals = calculateOrderTotals([
      { unitPriceCents: 1000, taxRateBps: 500, quantity: 2 },
      { unitPriceCents: 425, taxRateBps: 500, quantity: 1 },
    ]);

    expect(totals).toEqual({
      subtotalCents: 2425,
      taxCents: 121,
      totalCents: 2546,
    });
  });

  it("returns zero totals for no lines", () => {
    expect(calculateOrderTotals([])).toEqual({
      subtotalCents: 0,
      taxCents: 0,
      totalCents: 0,
    });
  });

  it("keeps per-item tax overrides when lines differ", () => {
    const totals = calculateOrderTotals([
      { unitPriceCents: 1000, taxRateBps: 500, quantity: 1 },
      { unitPriceCents: 1000, taxRateBps: 875, quantity: 1 },
    ]);

    expect(totals.taxCents).toBe(138);
  });
});

describe("calculateOrderTotalsWithTip", () => {
  const lines = [{ unitPriceCents: 1000, taxRateBps: 500, quantity: 2 }];

  it("calculates percentage tips from the pre-tax subtotal", () => {
    expect(
      calculateOrderTotalsWithTip(lines, { mode: "percent", percent: 15 }),
    ).toEqual({
      subtotalCents: 2000,
      taxCents: 100,
      tipCents: 300,
      totalCents: 2400,
    });
  });

  it("caps percentage tips at the same maximum as flat tips", () => {
    expect(
      calculateOrderTotalsWithTip(
        [{ unitPriceCents: 50_000, taxRateBps: 0, quantity: 1 }],
        { mode: "percent", percent: 30 },
      ),
    ).toEqual({
      subtotalCents: 50_000,
      taxCents: 0,
      tipCents: 10_000,
      totalCents: 60_000,
    });
  });

  it("adds a flat tip to the payable total", () => {
    expect(
      calculateOrderTotalsWithTip(lines, { mode: "flat", amountCents: 250 }),
    ).toEqual({
      subtotalCents: 2000,
      taxCents: 100,
      tipCents: 250,
      totalCents: 2350,
    });
  });

  it("defaults to no tip", () => {
    expect(calculateOrderTotalsWithTip(lines).tipCents).toBe(0);
  });
});

describe("tipSchema", () => {
  it("defaults a missing tip to none", () => {
    expect(tipSchema.parse(undefined)).toEqual({ mode: "none" });
  });

  it("parses flat text into server-calculated cents", () => {
    expect(tipSchema.parse({ mode: "flat", amount: " 5,50 " })).toEqual({
      mode: "flat",
      amountCents: 550,
    });
  });

  it("rejects invalid percentages and excessive flat amounts", () => {
    expect(
      tipSchema.safeParse({ mode: "percent", percent: 50 }).success,
    ).toBe(false);
    expect(
      tipSchema.safeParse({ mode: "flat", amount: "1000.00" }).success,
    ).toBe(false);
  });
});

describe("resolveTaxRateBps", () => {
  it("uses the restaurant default when an item has no override", () => {
    expect(resolveTaxRateBps(null, 500)).toBe(500);
    expect(resolveTaxRateBps(undefined, 825)).toBe(825);
  });

  it("lets an explicit item override win", () => {
    expect(resolveTaxRateBps(0, 500)).toBe(0);
    expect(resolveTaxRateBps(875, 500)).toBe(875);
  });
});

describe("order status transitions", () => {
  it("lets kitchen move placed orders toward ready", () => {
    expect(canTransitionOrder("kitchen", "placed", "preparing")).toBe(true);
    expect(canTransitionOrder("kitchen", "preparing", "ready")).toBe(true);
    expect(canTransitionOrder("kitchen", "ready", "served")).toBe(false);
  });

  it("lets servers serve but not take payment", () => {
    expect(canTransitionOrder("server", "ready", "served")).toBe(true);
    expect(canTransitionOrder("server", "served", "paid")).toBe(false);
  });

  it("lets cashiers take payment", () => {
    expect(canTransitionOrder("cashier", "served", "paid")).toBe(true);
  });

  it("keeps kitchen stations out of front-of-house roles", () => {
    expect(canTransitionOrder("server", "placed", "preparing")).toBe(false);
    expect(canTransitionOrder("cashier", "placed", "preparing")).toBe(false);
    expect(canTransitionOrder("cashier", "preparing", "ready")).toBe(false);
    expect(canTransitionOrder("owner", "preparing", "ready")).toBe(true);
  });

  it("restricts cancellation to managers and rejects terminal states", () => {
    expect(canTransitionOrder("owner", "placed", "cancelled")).toBe(true);
    expect(canTransitionOrder("server", "placed", "cancelled")).toBe(false);
    expect(canTransitionOrder("owner", "paid", "cancelled")).toBe(false);
    expect(nextOrderStatuses("kitchen", "paid")).toEqual([]);
  });
});

describe("qrOrderSchema", () => {
  const itemId = "b4f0e490-b0d2-4f3f-a8b2-24b37a9a39d1";
  const baseInput = {
    slug: "demo-bistro",
    tableToken: "t1",
    orderId: "7b731ba7-a8f3-40f1-b3f8-6f4b2bfd7f62",
    customerName: "Marie Tremblay",
    customerEmail: "marie@example.com",
    customerPhone: "416-555-1234",
    items: [{ menuItemId: itemId, quantity: 2 }],
  };

  it("accepts a valid QR order and defaults notes", () => {
    const parsed = qrOrderSchema.safeParse(baseInput);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.notes).toBe("");
    }
  });

  it("accepts table QR orders without contact details", () => {
    const tableOrder = {
      slug: baseInput.slug,
      tableToken: baseInput.tableToken,
      orderId: baseInput.orderId,
      items: baseInput.items,
    };
    const parsed = qrOrderSchema.safeParse(tableOrder);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.customerName).toBeUndefined();
    }
  });

  it("rejects duplicate menu items and invalid tokens", () => {
    expect(
      qrOrderSchema.safeParse({
        ...baseInput,
        items: [
          { menuItemId: itemId, quantity: 1 },
          { menuItemId: itemId, quantity: 2 },
        ],
      }).success,
    ).toBe(false);
    expect(
      qrOrderSchema.safeParse({ ...baseInput, tableToken: "not valid!" }).success,
    ).toBe(false);
  });

  it("rejects empty carts and zero quantities", () => {
    expect(qrOrderSchema.safeParse({ ...baseInput, items: [] }).success).toBe(false);
    expect(
      qrOrderSchema.safeParse({
        ...baseInput,
        items: [{ menuItemId: itemId, quantity: 0 }],
      }).success,
    ).toBe(false);
  });

  it("validates guest contact details when a client sends them", () => {
    expect(qrOrderSchema.safeParse({ ...baseInput, customerName: "  " }).success).toBe(false);
    expect(
      qrOrderSchema.safeParse({ ...baseInput, customerEmail: "not-an-email" }).success,
    ).toBe(false);
    expect(
      qrOrderSchema.safeParse({ ...baseInput, customerPhone: "123" }).success,
    ).toBe(false);
    expect(
      qrOrderSchema.safeParse({ ...baseInput, customerPhone: "(416) 555-1234" }).success,
    ).toBe(true);
  });

  it("accepts explicit default removals but rejects overlap with add-ons", () => {
    const addon = "11111111-1111-4111-8111-111111111111";
    const removed = "22222222-2222-4222-8222-222222222222";
    expect(
      qrOrderSchema.safeParse({
        ...baseInput,
        items: [
          {
            menuItemId: itemId,
            quantity: 1,
            modifierIds: [addon],
            removedModifierIds: [removed],
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      qrOrderSchema.safeParse({
        ...baseInput,
        items: [
          {
            menuItemId: itemId,
            quantity: 1,
            modifierIds: [addon],
            removedModifierIds: [addon],
          },
        ],
      }).success,
    ).toBe(false);
  });
});

describe("onlineOrderSchema", () => {
  const itemId = "b4f0e490-b0d2-4f3f-a8b2-24b37a9a39d1";
  const baseInput = {
    slug: "demo-bistro",
    orderId: "7b731ba7-a8f3-40f1-b3f8-6f4b2bfd7f62",
    orderType: "takeout" as const,
    customerName: "Marie Tremblay",
    customerEmail: "marie@example.com",
    customerPhone: "416-555-1234",
    items: [{ menuItemId: itemId, quantity: 2 }],
  };

  it("accepts a takeout order with contact details and no table", () => {
    const parsed = onlineOrderSchema.safeParse(baseInput);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.tableToken).toBeUndefined();
      expect(parsed.data.customerName).toBe("Marie Tremblay");
    }
  });

  it("rejects missing contact details and a table token", () => {
    expect(
      onlineOrderSchema.safeParse({
        ...baseInput,
        customerEmail: "",
      }).success,
    ).toBe(false);
    expect(
      onlineOrderSchema.safeParse({
        ...baseInput,
        tableToken: "t1",
      }).success,
    ).toBe(false);
  });
});

describe("public order body normalization", () => {
  const orderId = "7b731ba7-a8f3-40f1-b3f8-6f4b2bfd7f62";

  it("treats legacy QR bodies without orderType as QR orders", () => {
    expect(
      normalizePublicOrderBody({
        slug: "demo-bistro",
        tableToken: "t1",
        orderId,
      }),
    ).toEqual({
      slug: "demo-bistro",
      tableToken: "t1",
      orderId,
      orderType: "qr",
    });
  });

  it("leaves explicit takeout bodies untouched", () => {
    const body = { slug: "demo-bistro", orderType: "takeout", orderId };
    expect(normalizePublicOrderBody(body)).toBe(body);
  });
});

describe("publicMenuQuerySchema", () => {
  it("allows online menus without a table token", () => {
    const parsed = publicMenuQuerySchema.safeParse({
      slug: "demo-bistro",
      scope: "online",
    });
    expect(parsed.success).toBe(true);
  });

  it("requires a token for QR menus and forbids one for online menus", () => {
    expect(
      publicMenuQuerySchema.safeParse({ slug: "demo-bistro", scope: "qr" })
        .success,
    ).toBe(false);
    expect(
      publicMenuQuerySchema.safeParse({
        slug: "demo-bistro",
        scope: "online",
        tableToken: "t1",
      }).success,
    ).toBe(false);
  });
});

describe("order item modifier references", () => {
  const itemId = "b4f0e490-b0d2-4f3f-a8b2-24b37a9a39d1";
  const addon = "11111111-1111-4111-8111-111111111111";
  const removed = "22222222-2222-4222-8222-222222222222";

  it("keeps legacy two-part references valid", () => {
    expect(decodeOrderItemRef(encodeOrderItemRef(itemId, [addon]))).toEqual({
      menuItemId: itemId,
      modifierIds: [addon],
      removedModifierIds: [],
    });
  });

  it("round-trips selected add-ons and explicit default removals", () => {
    expect(decodeOrderItemRef(encodeOrderItemRef(itemId, [addon], [removed]))).toEqual({
      menuItemId: itemId,
      modifierIds: [addon],
      removedModifierIds: [removed],
    });
  });

  it("rejects overlapping or malformed encoded IDs", () => {
    expect(decodeOrderItemRef(`${itemId}::${addon}::${addon}`)).toBeNull();
    expect(decodeOrderItemRef(`${itemId}::not-a-uuid`)).toBeNull();
  });
});

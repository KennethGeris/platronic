import { describe, expect, it } from "vitest";
import { checkOrderReplay, orderFingerprint } from "@/lib/orders/integrity";

const baseInput = {
  restaurantId: "11111111-1111-4111-8111-111111111111",
  tableId: "22222222-2222-4222-8222-222222222222",
  orderType: "qr",
  notes: "  extra sauce  ",
  clientCreatedAt: "2026-11-27T12:00:00.000Z",
  customerName: "Alex",
  customerEmail: "alex@example.com",
  customerPhone: "416 555 1234",
  items: [
    {
      menuItemId: "33333333-3333-4333-8333-333333333333",
      quantity: 1,
      modifierIds: [
        "44444444-4444-4444-8444-444444444444",
        "55555555-5555-4555-8555-555555555555",
      ],
      removedModifierIds: ["66666666-6666-4666-8666-666666666666"],
    },
  ],
};

describe("orderFingerprint", () => {
  it("is stable for the same intent regardless of cart/modifier order", () => {
    const reordered = {
      ...baseInput,
      notes: "extra sauce",
      items: [
        {
          ...baseInput.items[0]!,
          modifierIds: [...baseInput.items[0]!.modifierIds].reverse(),
        },
      ],
    };

    expect(orderFingerprint(reordered)).toBe(orderFingerprint(baseInput));
  });

  it("treats missing contact details as null for table QR replays", () => {
    const withoutContact = {
      restaurantId: baseInput.restaurantId,
      tableId: baseInput.tableId,
      orderType: baseInput.orderType,
      notes: baseInput.notes,
      clientCreatedAt: baseInput.clientCreatedAt,
      items: baseInput.items,
    };

    expect(
      orderFingerprint({
        ...withoutContact,
        customerName: null,
        customerEmail: null,
        customerPhone: null,
      }),
    ).toBe(orderFingerprint(withoutContact));
  });

  it("separates takeout from QR even when both have no table", () => {
    const tableless = { ...baseInput, tableId: null };

    expect(
      orderFingerprint({ ...tableless, orderType: "takeout" }),
    ).not.toBe(orderFingerprint(tableless));
  });

  it("keeps no-tip requests compatible with pre-tip fingerprints", () => {
    expect(
      orderFingerprint({ ...baseInput, tip: { mode: "none" } }),
    ).toBe(orderFingerprint(baseInput));
  });

  it("changes when any authority-bearing choice changes", () => {
    const original = orderFingerprint(baseInput);

    expect(
      orderFingerprint({
        ...baseInput,
        tip: { mode: "flat", amountCents: 300 },
      }),
    ).not.toBe(original);
    expect(
      orderFingerprint({
        ...baseInput,
        items: [
          {
            ...baseInput.items[0]!,
            removedModifierIds: [],
          },
        ],
      }),
    ).not.toBe(original);
    expect(
      orderFingerprint({ ...baseInput, customerEmail: "other@example.com" }),
    ).not.toBe(original);
    expect(orderFingerprint({ ...baseInput, tableId: null })).not.toBe(
      original,
    );
  });
});

describe("checkOrderReplay", () => {
  it("preserves the query error message for server logging", async () => {
    const admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: null,
              error: {
                message: "column orders.idempotency_fingerprint does not exist",
              },
            }),
          }),
        }),
      }),
    } as never;

    await expect(
      checkOrderReplay(
        admin,
        baseInput.items[0]!.menuItemId,
        baseInput.restaurantId,
        "fingerprint",
      ),
    ).resolves.toEqual({
      status: "error",
      message: "column orders.idempotency_fingerprint does not exist",
    });
  });
});

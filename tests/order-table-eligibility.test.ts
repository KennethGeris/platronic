import { describe, expect, it } from "vitest";
import {
  checkOrderTableEligibility,
  isOrderTableGuardError,
  orderTableId,
} from "@/lib/orders/table-eligibility";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";

function adminFor(result: {
  data?: { id: string; status: string } | null;
  error?: { message: string } | null;
}) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: result.data ?? null,
              error: result.error ?? null,
            }),
          }),
        }),
      }),
    }),
  } as never;
}

describe("orderTableId", () => {
  it("keeps dine-in and QR tables but drops takeout tables", () => {
    expect(orderTableId("dine_in", TABLE_ID)).toBe(TABLE_ID);
    expect(orderTableId("qr", TABLE_ID)).toBe(TABLE_ID);
    expect(orderTableId("takeout", TABLE_ID)).toBeNull();
  });
});

describe("checkOrderTableEligibility", () => {
  it("accepts an occupied table in the tenant", async () => {
    await expect(
      checkOrderTableEligibility(
        adminFor({ data: { id: TABLE_ID, status: "occupied" } }),
        TENANT_ID,
        TABLE_ID,
      ),
    ).resolves.toBe("ok");
  });

  it("rejects a table that exists but is not occupied", async () => {
    for (const status of ["available", "reserved", "inactive"]) {
      await expect(
        checkOrderTableEligibility(
          adminFor({ data: { id: TABLE_ID, status } }),
          TENANT_ID,
          TABLE_ID,
        ),
      ).resolves.toBe("tableNotOccupied");
    }
  });

  it("rejects a missing or foreign table", async () => {
    await expect(
      checkOrderTableEligibility(adminFor({ data: null }), TENANT_ID, TABLE_ID),
    ).resolves.toBe("invalidTable");
    await expect(
      checkOrderTableEligibility(
        adminFor({ error: { message: "permission denied" } }),
        TENANT_ID,
        TABLE_ID,
      ),
    ).resolves.toBe("invalidTable");
  });
});

describe("isOrderTableGuardError", () => {
  it("recognizes the migration 0019 check violations only", () => {
    expect(
      isOrderTableGuardError({
        code: "23514",
        message: 'new row violates check constraint "dine_in_orders_require_occupied_table"',
      }),
    ).toBe(true);
    expect(
      isOrderTableGuardError({ code: "23505", message: "duplicate key" }),
    ).toBe(false);
    expect(isOrderTableGuardError(null)).toBe(false);
  });
});

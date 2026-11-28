import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const ORDER_ID = "33333333-3333-4333-8333-333333333333";
const MENU_ITEM_ID = "44444444-4444-4444-8444-444444444444";

type Call = {
  table: string;
  operations: Array<[string, unknown[]]>;
  insert?: unknown;
  update?: unknown;
};

function createAdminMock(tableStatus: string) {
  const calls: Call[] = [];
  const admin = {
    from(table: string) {
      const call: Call = { table, operations: [] };
      calls.push(call);
      const query: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "is",
        "neq",
        "in",
        "order",
        "limit",
        "update",
        "insert",
        "delete",
      ]) {
        query[method] = (...args: unknown[]) => {
          call.operations.push([method, args]);
          if (method === "insert") call.insert = args[0];
          if (method === "update") call.update = args[0];
          return query;
        };
      }
      query.maybeSingle = async () => ({
        data:
          table === "dining_tables"
            ? { id: TABLE_ID, status: tableStatus }
            : null,
        error: null,
      });
      query.single = query.maybeSingle;
      query.then = (
        resolve: (value: { data: unknown[]; error: null }) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) => Promise.resolve({ data: [], error: null }).then(resolve, reject);
      return query;
    },
  };
  return { admin, calls };
}

const { adminRef, revalidatePath } = vi.hoisted(() => ({
  adminRef: { current: null as ReturnType<typeof createAdminMock> | null },
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => adminRef.current?.admin,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/dal", () => ({
  requireSession: vi.fn(async () => ({
    role: "server",
    user: { id: "owner-user" },
    restaurant: { id: TENANT_ID, default_tax_rate_bps: 500 },
  })),
}));
vi.mock("@/lib/auth/roles", () => ({
  canRecordPayments: () => true,
  canTakeOrders: () => true,
}));
vi.mock("@/lib/modules/access", () => ({ canAccessModule: () => true }));
vi.mock("@/lib/menu/repository", () => ({
  listMenu: vi.fn(),
  listActiveMenuModifiers: vi.fn(),
}));

import { createOrderAction } from "@/lib/orders/actions";

function formData(orderType: "dine_in" | "takeout") {
  const data = new FormData();
  data.set("orderId", ORDER_ID);
  data.set("restaurantId", TENANT_ID);
  data.set("orderType", orderType);
  data.set("tableId", TABLE_ID);
  data.set("notes", "");
  data.set("clientCreatedAt", "2026-11-27T12:00:00.000Z");
  data.set(`item-${MENU_ITEM_ID}`, "1");
  return data;
}

describe("createOrderAction table destination", () => {
  beforeEach(() => {
    adminRef.current = null;
    revalidatePath.mockClear();
  });

  it("refuses a dine-in order when the table is not occupied", async () => {
    adminRef.current = createAdminMock("available");

    await expect(
      createOrderAction({}, formData("dine_in")),
    ).resolves.toEqual({ error: "tableNotOccupied" });

    const tableCall = adminRef.current.calls.find(
      (call) => call.table === "dining_tables",
    );
    expect(tableCall?.operations).toContainEqual(["eq", ["id", TABLE_ID]]);
    expect(tableCall?.operations).toContainEqual([
      "eq",
      ["restaurant_id", TENANT_ID],
    ]);
    expect(
      adminRef.current.calls.some(
        (call) => call.table === "orders" && call.insert,
      ),
    ).toBe(false);
  });

  it("requires a table for dine-in orders", async () => {
    adminRef.current = createAdminMock("occupied");
    const data = formData("dine_in");
    data.set("tableId", "");

    await expect(createOrderAction({}, data)).resolves.toEqual({
      error: "tableRequired",
    });
  });
});

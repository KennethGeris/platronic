import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";

type QueryResult = { data?: unknown; error?: unknown };
type FilterCall = { method: string; args: unknown[] };
type FromCall = { table: string; filters: FilterCall[] };

function createServerMock(resultsByTable: Record<string, QueryResult>) {
  const calls: FromCall[] = [];
  const client = {
    from(table: string) {
      const call: FromCall = { table, filters: [] };
      calls.push(call);
      const query: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "in",
        "gte",
        "neq",
        "order",
        "limit",
      ]) {
        query[method] = (...args: unknown[]) => {
          call.filters.push({ method, args });
          return query;
        };
      }
      query.maybeSingle = () => query;
      query.then = (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) =>
        Promise.resolve(resultsByTable[table] ?? { data: [], error: null }).then(
          resolve,
          reject,
        );
      return query;
    },
  };
  return { client, calls };
}

const { clientRef } = vi.hoisted(() => ({
  clientRef: { current: null as ReturnType<typeof createServerMock> | null },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => clientRef.current?.client,
}));

import { getFloorSnapshot } from "@/lib/floor-plans/repository";

describe("getFloorSnapshot", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it("keeps table-assigned orders that have no table session yet", async () => {
    const unlinkedOrder = {
      id: "33333333-3333-4333-8333-333333333333",
      restaurant_id: TENANT_ID,
      table_id: TABLE_ID,
      table_session_id: null,
      status: "placed",
      order_number: 7,
      created_at: "2026-11-27T12:00:00.000Z",
    };
    clientRef.current = createServerMock({
      floor_plans: { data: null, error: null },
      floor_sections: { data: [], error: null },
      dining_tables: { data: [], error: null },
      table_sessions: { data: [], error: null },
      reservations: { data: [], error: null },
      orders: { data: [unlinkedOrder], error: null },
      payments: { data: [], error: null },
    });

    const snapshot = await getFloorSnapshot(TENANT_ID);

    expect(snapshot.orders).toEqual([unlinkedOrder]);
    const orderQuery = clientRef.current.calls.find(
      (call) => call.table === "orders",
    )!;
    expect(orderQuery.filters).toContainEqual({
      method: "eq",
      args: ["restaurant_id", TENANT_ID],
    });
    expect(orderQuery.filters).toContainEqual({
      method: "neq",
      args: ["status", "paid"],
    });
    expect(orderQuery.filters).toContainEqual({
      method: "neq",
      args: ["status", "cancelled"],
    });
  });

  it.each([
    "floor_plans",
    "floor_sections",
    "dining_tables",
    "table_sessions",
    "reservations",
    "orders",
    "payments",
  ])("throws when the %s query fails", async (table) => {
    clientRef.current = createServerMock({
      floor_plans: { data: null, error: null },
      floor_sections: { data: [], error: null },
      dining_tables: { data: [], error: null },
      table_sessions: { data: [], error: null },
      reservations: { data: [], error: null },
      orders: { data: [], error: null },
      payments: { data: [], error: null },
      [table]: { data: null, error: { message: `${table} failed` } },
    });

    await expect(getFloorSnapshot(TENANT_ID)).rejects.toThrow(
      `${table} failed`,
    );
  });
});

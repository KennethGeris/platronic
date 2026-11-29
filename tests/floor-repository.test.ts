import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const PLAN_ID = "44444444-4444-4444-8444-444444444444";
const OLD_SECTION_ID = "55555555-5555-4555-8555-555555555555";
const RETIRED_SECTION_ID = "99999999-9999-4999-8999-999999999999";

type QueryResult = { data?: unknown; error?: unknown };
type TableResults = QueryResult | QueryResult[];
type FilterCall = { method: string; args: unknown[] };
type FromCall = { table: string; filters: FilterCall[]; operations: string[] };

function createServerMock(resultsByTable: Record<string, TableResults>) {
  const calls: FromCall[] = [];
  const client = {
    from(table: string) {
      const call: FromCall = { table, filters: [], operations: [] };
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
        "upsert",
        "update",
        "delete",
      ]) {
        query[method] = (...args: unknown[]) => {
          call.filters.push({ method, args });
          call.operations.push(method);
          return query;
        };
      }
      query.maybeSingle = () => query;
      query.single = () => query;
      query.then = (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) => {
        const queued = resultsByTable[table];
        const result = Array.isArray(queued)
          ? (queued.shift() ?? { data: [], error: null })
          : (queued ?? { data: [], error: null });
        return Promise.resolve(result).then(resolve, reject);
      };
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

import {
  getFloorSnapshot,
  saveFloorPlan,
} from "@/lib/floor-plans/repository";
import { reconcileFloorSections } from "@/lib/floor-plans/section-reconciliation";
import type {
  SectionWrite,
  TablePlacementWrite,
} from "@/lib/floor-plans/types";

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

function floorPlanInput() {
  return {
    name: "Main floor",
    width: 1200,
    height: 800,
    gridSize: 20,
  };
}

function floorSection(): SectionWrite {
  return { name: "Main", color: "#123456", sortOrder: 0 };
}

function floorPlacement(): TablePlacementWrite {
  return {
    id: TABLE_ID,
    label: "t1",
    seats: 2,
    x: 40,
    y: 40,
    width: 96,
    height: 72,
    shape: "round",
    rotation: 0,
    sectionIndex: 0,
    isActive: true,
  };
}

function currentTable(sectionId: string | null = OLD_SECTION_ID) {
  return {
    id: TABLE_ID,
    status: "available",
    is_active: true,
    section_id: sectionId,
  };
}

describe("saveFloorPlan safety", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it("writes replacement sections before deleting any old section", async () => {
    clientRef.current = createServerMock({
      floor_plans: { data: { id: PLAN_ID }, error: null },
      floor_sections: [
        {
          data: [
            { id: OLD_SECTION_ID, sort_order: 0 },
            { id: RETIRED_SECTION_ID, sort_order: 1 },
          ],
          error: null,
        },
        { data: null, error: null },
        { data: null, error: null },
      ],
      dining_tables: [
        { data: [currentTable()], error: null },
        { data: null, error: null },
      ],
    });

    await saveFloorPlan(
      TENANT_ID,
      floorPlanInput(),
      [floorSection()],
      [floorPlacement()],
      [TABLE_ID],
    );

    const calls = clientRef.current.calls;
    const upsertIndex = calls.findIndex(
      (call) =>
        call.table === "floor_sections" &&
        call.operations.includes("upsert"),
    );
    const deleteIndex = calls.findIndex(
      (call) =>
        call.table === "floor_sections" &&
        call.operations.includes("delete"),
    );
    expect(upsertIndex).toBeGreaterThanOrEqual(0);
    expect(deleteIndex).toBeGreaterThan(upsertIndex);
  });

  it("leaves old sections in place when a table update fails", async () => {
    clientRef.current = createServerMock({
      floor_plans: { data: { id: PLAN_ID }, error: null },
      floor_sections: [
        { data: [{ id: OLD_SECTION_ID, sort_order: 0 }], error: null },
        { data: null, error: null },
      ],
      dining_tables: [
        { data: [currentTable()], error: null },
        { data: null, error: { message: "table update down" } },
      ],
    });

    await expect(
      saveFloorPlan(
        TENANT_ID,
        floorPlanInput(),
        [floorSection()],
        [floorPlacement()],
        [TABLE_ID],
      ),
    ).rejects.toThrow("table update down");

    expect(
      clientRef.current.calls.some(
        (call) =>
          call.table === "floor_sections" &&
          call.operations.includes("delete"),
      ),
    ).toBe(false);
  });

  it("keeps an old section still used by a table outside the payload", async () => {
    const unplacedTableId = "66666666-6666-4666-8666-666666666666";
    const retiredSectionId = "77777777-7777-4777-8777-777777777777";
    clientRef.current = createServerMock({
      floor_plans: { data: { id: PLAN_ID }, error: null },
      floor_sections: [
        {
          data: [
            { id: OLD_SECTION_ID, sort_order: 0 },
            { id: retiredSectionId, sort_order: 1 },
          ],
          error: null,
        },
        { data: null, error: null },
      ],
      dining_tables: [
        {
          data: [
            currentTable(),
            {
              id: unplacedTableId,
              status: "available",
              is_active: true,
              section_id: retiredSectionId,
            },
          ],
          error: null,
        },
        { data: null, error: null },
      ],
    });

    await saveFloorPlan(
      TENANT_ID,
      floorPlanInput(),
      [floorSection()],
      [floorPlacement()],
      [TABLE_ID, unplacedTableId],
    );

    expect(
      clientRef.current.calls.some(
        (call) =>
          call.table === "floor_sections" &&
          call.operations.includes("delete"),
      ),
    ).toBe(false);
  });
});

describe("reconcileFloorSections", () => {
  const context = {
    restaurantId: TENANT_ID,
    floorPlanId: PLAN_ID,
    newId: () => "88888888-8888-4888-8888-888888888888",
  };

  it("reuses ordered section ids when the count is unchanged", () => {
    const result = reconcileFloorSections(
      [{ id: "a" }, { id: "b" }],
      [floorSection(), { ...floorSection(), name: "Side" }],
      context,
    );

    expect(result.rows.map((row) => row.id)).toEqual(["a", "b"]);
    expect(result.obsoleteIds).toEqual([]);
  });

  it("creates ids for added sections and reports removed ones", () => {
    const result = reconcileFloorSections(
      [{ id: "a" }, { id: "b" }],
      [floorSection()],
      context,
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].id).toBe("a");
    expect(result.obsoleteIds).toEqual(["b"]);
  });
});

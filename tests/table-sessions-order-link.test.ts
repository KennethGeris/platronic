import { beforeEach, describe, expect, it, vi } from "vitest";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_TABLE_ID = "33333333-3333-4333-8333-333333333333";
const RESTAURANT_ID = "44444444-4444-4444-8444-444444444444";
const ORDER_ID = "55555555-5555-4555-8555-555555555555";
const LAST_CLOSED_AT = "2026-11-27T10:00:00.000Z";

type QueryResult = { data?: unknown; error?: { message: string } | null };
type FilterCall = { method: string; args: unknown[] };
type FromCall = { table: string; filters: FilterCall[]; update?: unknown };

function createAdminMock(resultsByTable: Record<string, QueryResult[]>) {
  const calls: FromCall[] = [];
  const cursors: Record<string, number> = {};
  const admin = {
    from(table: string) {
      const call: FromCall = { table, filters: [] };
      calls.push(call);
      const query: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "is",
        "neq",
        "gte",
        "order",
        "limit",
        "in",
      ]) {
        query[method] = (...args: unknown[]) => {
          call.filters.push({ method, args });
          return query;
        };
      }
      query.maybeSingle = () => query;
      query.update = (value: unknown) => {
        call.update = value;
        return query;
      };
      query.then = (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) => {
        const cursor = cursors[table] ?? 0;
        cursors[table] = cursor + 1;
        return Promise.resolve(
          resultsByTable[table]?.[cursor] ?? { data: null, error: null },
        ).then(resolve, reject);
      };
      return query;
    },
  };
  return { admin, calls };
}

const { adminRef } = vi.hoisted(() => ({
  adminRef: { current: null as ReturnType<typeof createAdminMock> | null },
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => adminRef.current?.admin,
}));

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import {
  linkOrderToOpenTableSession,
  linkOrdersToSession,
  linkOrderToSession,
} from "@/lib/table-sessions/repository";

function setAdmin(results: Record<string, QueryResult[]>) {
  const mock = createAdminMock(results);
  adminRef.current = mock;
  return mock;
}

function filtersFor(calls: FromCall[], table: string, withUpdate = false) {
  return calls.find(
    (call) => call.table === table && Boolean(call.update) === withUpdate,
  )!.filters;
}

describe("linkOrdersToSession", () => {
  beforeEach(() => {
    adminRef.current = null;
  });

  it("adopts active table orders created since the last closed session", async () => {
    const { calls } = setAdmin({
      table_sessions: [
        {
          data: { id: SESSION_ID, table_id: TABLE_ID },
          error: null,
        },
        { data: { closed_at: LAST_CLOSED_AT }, error: null },
      ],
      orders: [
        { data: [{ id: ORDER_ID }, { id: ORDER_ID.replace("5", "6") }], error: null },
        { error: null },
      ],
    });

    await expect(
      linkOrdersToSession(RESTAURANT_ID, TABLE_ID, SESSION_ID),
    ).resolves.toBe(2);

    const candidateFilters = filtersFor(calls, "orders");
    expect(candidateFilters).toContainEqual({
      method: "eq",
      args: ["restaurant_id", RESTAURANT_ID],
    });
    expect(candidateFilters).toContainEqual({
      method: "eq",
      args: ["table_id", TABLE_ID],
    });
    expect(candidateFilters).toContainEqual({
      method: "is",
      args: ["table_session_id", null],
    });
    expect(candidateFilters).toContainEqual({
      method: "neq",
      args: ["status", "paid"],
    });
    expect(candidateFilters).toContainEqual({
      method: "neq",
      args: ["status", "cancelled"],
    });
    expect(candidateFilters).toContainEqual({
      method: "gte",
      args: ["created_at", LAST_CLOSED_AT],
    });

    const updateCall = calls.find((call) => call.table === "orders" && call.update)!;
    expect(updateCall.update).toMatchObject({ table_session_id: SESSION_ID });
    expect(updateCall.filters).toContainEqual({
      method: "is",
      args: ["table_session_id", null],
    });
  });

  it("does nothing when the session is not open for the tenant and table", async () => {
    setAdmin({
      table_sessions: [{ data: null, error: null }],
      orders: [],
    });

    await expect(
      linkOrdersToSession(RESTAURANT_ID, TABLE_ID, SESSION_ID),
    ).resolves.toBe(0);
  });

  it("throws when the adoption update fails", async () => {
    setAdmin({
      table_sessions: [
        { data: { id: SESSION_ID, table_id: TABLE_ID }, error: null },
        { data: { closed_at: LAST_CLOSED_AT }, error: null },
      ],
      orders: [
        { data: [{ id: ORDER_ID }], error: null },
        { error: { message: "permission denied" } },
      ],
    });

    await expect(
      linkOrdersToSession(RESTAURANT_ID, TABLE_ID, SESSION_ID),
    ).rejects.toThrow("permission denied");
  });
});

describe("linkOrderToSession", () => {
  beforeEach(() => {
    adminRef.current = null;
  });

  it("refuses to move an order assigned to a different table", async () => {
    const { calls } = setAdmin({
      table_sessions: [
        { data: { id: SESSION_ID, table_id: TABLE_ID, status: "open" }, error: null },
      ],
      orders: [
        {
          data: {
            id: ORDER_ID,
            table_id: OTHER_TABLE_ID,
            table_session_id: null,
          },
          error: null,
        },
      ],
    });

    await expect(
      linkOrderToSession(RESTAURANT_ID, ORDER_ID, SESSION_ID),
    ).resolves.toBe(false);
    expect(calls.some((call) => call.table === "orders" && call.update)).toBe(false);
  });

  it("adopts the session table for an order with no table", async () => {
    const { calls } = setAdmin({
      table_sessions: [
        { data: { id: SESSION_ID, table_id: TABLE_ID, status: "open" }, error: null },
      ],
      orders: [
        {
          data: { id: ORDER_ID, table_id: null, table_session_id: null },
          error: null,
        },
        { error: null },
      ],
    });

    await expect(
      linkOrderToSession(RESTAURANT_ID, ORDER_ID, SESSION_ID),
    ).resolves.toBe(true);
    const updateCall = calls.find((call) => call.table === "orders" && call.update)!;
    expect(updateCall.update).toMatchObject({
      table_session_id: SESSION_ID,
      table_id: TABLE_ID,
    });
  });
});

describe("linkOrderToOpenTableSession", () => {
  beforeEach(() => {
    adminRef.current = null;
  });

  it("links a new dine-in order to the table's open session", async () => {
    const { calls } = setAdmin({
      table_sessions: [
        { data: { id: SESSION_ID }, error: null },
        {
          data: { id: SESSION_ID, table_id: TABLE_ID, status: "open" },
          error: null,
        },
      ],
      orders: [
        {
          data: { id: ORDER_ID, table_id: TABLE_ID, table_session_id: null },
          error: null,
        },
        { error: null },
      ],
    });

    await expect(
      linkOrderToOpenTableSession(RESTAURANT_ID, TABLE_ID, ORDER_ID),
    ).resolves.toBe("linked");

    const lookup = calls.find(
      (call) => call.table === "table_sessions",
    )!.filters;
    expect(lookup).toContainEqual({ method: "eq", args: ["table_id", TABLE_ID] });
    expect(lookup).toContainEqual({ method: "eq", args: ["status", "open"] });
    const updateCall = calls.find(
      (call) => call.table === "orders" && call.update,
    )!;
    expect(updateCall.update).toMatchObject({
      table_session_id: SESSION_ID,
    });
  });

  it("returns noSession when the table has no open visit", async () => {
    setAdmin({
      table_sessions: [{ data: null, error: null }],
      orders: [],
    });

    await expect(
      linkOrderToOpenTableSession(RESTAURANT_ID, TABLE_ID, ORDER_ID),
    ).resolves.toBe("noSession");
  });

  it("returns error when the session lookup fails", async () => {
    setAdmin({
      table_sessions: [{ error: { message: "sessions down" } }],
      orders: [],
    });

    await expect(
      linkOrderToOpenTableSession(RESTAURANT_ID, TABLE_ID, ORDER_ID),
    ).resolves.toBe("error");
  });
});

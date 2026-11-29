import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const SESSION_ID = "22222222-2222-4222-8222-222222222222";

type QueryResult = { data?: unknown; error?: unknown };

function createServerMock(resultsByTable: Record<string, QueryResult>) {
  const client = {
    from(table: string) {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "order", "limit"]) {
        query[method] = () => query;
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
  return { client };
}

const { clientRef } = vi.hoisted(() => ({
  clientRef: { current: null as ReturnType<typeof createServerMock> | null },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => clientRef.current?.client,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: vi.fn(() => ({})),
}));

import { getSessionDetail } from "@/lib/table-sessions/repository";

function baseline(): Record<string, QueryResult> {
  return {
    table_sessions: {
      data: {
        id: SESSION_ID,
        restaurant_id: TENANT_ID,
        table_id: "33333333-3333-4333-8333-333333333333",
        status: "open",
        opened_at: "2026-11-28T12:00:00.000Z",
      },
      error: null,
    },
    orders: { data: [], error: null },
    order_items: { data: [], error: null },
    payments: { data: [], error: null },
    bill_splits: { data: [], error: null },
    bill_split_items: { data: [], error: null },
  };
}

describe("getSessionDetail", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it("returns null only for a genuinely missing session", async () => {
    const results = baseline();
    results.table_sessions = { data: null, error: null };
    clientRef.current = createServerMock(results);

    await expect(getSessionDetail(TENANT_ID, SESSION_ID)).resolves.toBeNull();
  });

  it("throws when the session lookup itself fails", async () => {
    const results = baseline();
    results.table_sessions = {
      data: null,
      error: { message: "session lookup failed" },
    };
    clientRef.current = createServerMock(results);

    await expect(getSessionDetail(TENANT_ID, SESSION_ID)).rejects.toThrow(
      "session lookup failed",
    );
  });

  it.each([
    "orders",
    "order_items",
    "payments",
    "bill_splits",
    "bill_split_items",
  ])("throws when the %s query fails", async (table) => {
    const results = baseline();
    results[table] = { data: null, error: { message: `${table} failed` } };
    clientRef.current = createServerMock(results);

    await expect(getSessionDetail(TENANT_ID, SESSION_ID)).rejects.toThrow(
      `${table} failed`,
    );
  });

  it("returns an empty detail for a session with no rows", async () => {
    clientRef.current = createServerMock(baseline());

    const detail = await getSessionDetail(TENANT_ID, SESSION_ID);

    expect(detail?.session.id).toBe(SESSION_ID);
    expect(detail?.orders).toEqual([]);
    expect(detail?.payments).toEqual([]);
    expect(detail?.splits).toEqual([]);
    expect(detail?.splitItems).toEqual([]);
  });
});

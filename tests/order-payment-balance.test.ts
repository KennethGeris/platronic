import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  outstandingCents,
  paidCentsByOrder,
} from "@/lib/orders/payment-balance";
import type { OrderRow } from "@/types/database";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const ORDER_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_ORDER_ID = "33333333-3333-4333-8333-333333333333";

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
      for (const method of ["select", "eq", "in", "order", "limit"]) {
        query[method] = (...args: unknown[]) => {
          call.filters.push({ method, args });
          return query;
        };
      }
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

import { listOrders } from "@/lib/orders/repository";

function servedOrder(): OrderRow {
  return {
    id: ORDER_ID,
    restaurant_id: TENANT_ID,
    order_number: 7,
    table_id: null,
    table_session_id: null,
    customer_id: null,
    order_type: "takeout",
    status: "served",
    subtotal_cents: 1000,
    tax_cents: 0,
    tip_cents: 0,
    total_cents: 1000,
    notes: null,
    customer_name: null,
    customer_email: null,
    customer_phone: null,
    created_by: null,
    client_created_at: null,
    idempotency_fingerprint: null,
    created_at: "2026-11-28T12:00:00.000Z",
    updated_at: "2026-11-28T12:00:00.000Z",
  };
}

describe("paidCentsByOrder", () => {
  it("sums only completed tenders for each order", () => {
    const totals = paidCentsByOrder([
      { order_id: ORDER_ID, amount_cents: 400, status: "completed" },
      { order_id: ORDER_ID, amount_cents: 300, status: "pending" },
      { order_id: OTHER_ORDER_ID, amount_cents: 900, status: "completed" },
      { order_id: OTHER_ORDER_ID, amount_cents: 100, status: "refunded" },
    ]);

    expect(totals.get(ORDER_ID)).toBe(400);
    expect(totals.get(OTHER_ORDER_ID)).toBe(900);
  });
});

describe("outstandingCents", () => {
  it("returns the unpaid balance after a partial payment", () => {
    expect(outstandingCents(1000, 400)).toBe(600);
  });

  it("clamps overpaid or negative totals to zero", () => {
    expect(outstandingCents(1000, 1200)).toBe(0);
    expect(outstandingCents(1000, -50)).toBe(1000);
  });
});

describe("listOrders payment totals", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it("loads tenant-scoped completed payments and exposes the paid amount", async () => {
    clientRef.current = createServerMock({
      orders: { data: [servedOrder()], error: null },
      order_items: { data: [], error: null },
      payments: {
        data: [
          { order_id: ORDER_ID, amount_cents: 400, status: "completed" },
          { order_id: ORDER_ID, amount_cents: 300, status: "failed" },
          { order_id: OTHER_ORDER_ID, amount_cents: 900, status: "completed" },
        ],
        error: null,
      },
    });

    const orders = await listOrders(TENANT_ID);

    expect(orders).toHaveLength(1);
    expect(orders[0].paid_cents).toBe(400);
    expect(outstandingCents(orders[0].total_cents, orders[0].paid_cents)).toBe(
      600,
    );

    const paymentQuery = clientRef.current.calls.find(
      (call) => call.table === "payments",
    )!;
    expect(paymentQuery.filters).toContainEqual({
      method: "eq",
      args: ["restaurant_id", TENANT_ID],
    });
    expect(paymentQuery.filters).toContainEqual({
      method: "in",
      args: ["order_id", [ORDER_ID]],
    });
    expect(paymentQuery.filters).toContainEqual({
      method: "eq",
      args: ["status", "completed"],
    });
  });

  it("filters active orders server-side by default", async () => {
    clientRef.current = createServerMock({
      orders: { data: [servedOrder()], error: null },
      order_items: { data: [], error: null },
      payments: { data: [], error: null },
    });

    await listOrders(TENANT_ID);

    const orderQuery = clientRef.current!.calls.find(
      (call) => call.table === "orders",
    )!;
    expect(orderQuery.filters).toContainEqual({
      method: "eq",
      args: ["restaurant_id", TENANT_ID],
    });
    expect(orderQuery.filters).toContainEqual({
      method: "in",
      args: ["status", ["placed", "preparing", "ready", "served"]],
    });
    expect(orderQuery.filters).toContainEqual({
      method: "order",
      args: ["created_at", { ascending: false }],
    });
    expect(orderQuery.filters).toContainEqual({ method: "limit", args: [50] });
  });

  it("does not filter by status for the all view", async () => {
    clientRef.current = createServerMock({
      orders: { data: [servedOrder()], error: null },
      order_items: { data: [], error: null },
      payments: { data: [], error: null },
    });

    await listOrders(TENANT_ID, "all");

    const orderQuery = clientRef.current!.calls.find(
      (call) => call.table === "orders",
    )!;
    expect(orderQuery.filters).toContainEqual({
      method: "eq",
      args: ["restaurant_id", TENANT_ID],
    });
    expect(
      orderQuery.filters.some(
        (filter) => filter.method === "in" && filter.args[0] === "status",
      ),
    ).toBe(false);
  });
});

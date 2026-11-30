import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const RESTAURANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const ORDER_ID = "33333333-3333-4333-8333-333333333333";
const MENU_ITEM_ID = "44444444-4444-4444-8444-444444444444";

type QueryResult = { data?: unknown; error?: unknown };
type FromCall = { table: string; operations: Array<[string, unknown[]]> };

const mocks = vi.hoisted(() => ({
  adminRef: { current: null as ReturnType<typeof createAdminMock> | null },
  revalidatePath: vi.fn(),
  linkOrderToOpenTableSession: vi.fn(),
  markOrderComplete: vi.fn(),
  checkOrderReplay: vi.fn(),
  checkOrderTableEligibility: vi.fn(),
  allowRequest: vi.fn(),
  isTrustedHost: vi.fn(),
  isSameOrigin: vi.fn(),
  requestIpFromHeaders: vi.fn(),
  requestProtocol: vi.fn(),
  trustProxyHeaders: vi.fn(),
}));

function createAdminMock(resultsByTable: Record<string, QueryResult[]>) {
  const calls: FromCall[] = [];
  const admin = {
    from(table: string) {
      const call: FromCall = { table, operations: [] };
      calls.push(call);
      const query: Record<string, unknown> = {};
      for (const method of [
        "select",
        "eq",
        "neq",
        "in",
        "order",
        "limit",
        "maybeSingle",
        "single",
        "delete",
      ]) {
        query[method] = (...args: unknown[]) => {
          call.operations.push([method, args]);
          return query;
        };
      }
      query.insert = (...args: unknown[]) => {
        call.operations.push(["insert", args]);
        return query;
      };
      query.then = (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) => {
        const queued = resultsByTable[table] ?? [];
        const result = queued.shift() ?? { data: [], error: null };
        return Promise.resolve(result).then(resolve, reject);
      };
      return query;
    },
  };
  return { admin, calls };
}

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => mocks.adminRef.current?.admin,
}));
vi.mock("@/lib/orders/integrity", () => ({
  checkOrderReplay: mocks.checkOrderReplay,
  markOrderComplete: mocks.markOrderComplete,
  orderFingerprint: vi.fn(() => "fingerprint"),
}));
vi.mock("@/lib/orders/table-eligibility", () => ({
  checkOrderTableEligibility: mocks.checkOrderTableEligibility,
  isOrderTableGuardError: vi.fn(() => false),
}));
vi.mock("@/lib/rate-limit", () => ({
  allowRequest: mocks.allowRequest,
  createPublicWriteRateLimitStore: vi.fn(() => ({})),
}));
vi.mock("@/lib/orders/public-request", () => ({
  isSameOrigin: mocks.isSameOrigin,
  isTrustedHost: mocks.isTrustedHost,
  requestIpFromHeaders: mocks.requestIpFromHeaders,
  requestProtocol: mocks.requestProtocol,
  trustProxyHeaders: mocks.trustProxyHeaders,
}));
vi.mock("@/lib/table-sessions/repository", () => ({
  linkOrderToOpenTableSession: mocks.linkOrderToOpenTableSession,
}));

import { POST } from "@/app/api/public/orders/route";

function qrRequest() {
  const body = {
    slug: "ken-s-diner",
    orderId: ORDER_ID,
    orderType: "qr",
    tableToken: "table-token",
    items: [
      {
        menuItemId: MENU_ITEM_ID,
        quantity: 1,
        modifierIds: [],
        removedModifierIds: [],
      },
    ],
    notes: "",
  };
  return {
    headers: new Headers({ origin: "http://localhost:3001" }),
    nextUrl: new URL("http://localhost:3001/api/public/orders"),
    json: async () => body,
  } as unknown as NextRequest;
}

function healthyAdmin(): Record<string, QueryResult[]> {
  return {
    restaurants: [
      { data: { id: RESTAURANT_ID, default_tax_rate_bps: 500 }, error: null },
    ],
    dining_tables: [{ data: { id: TABLE_ID }, error: null }],
    menu_items: [
      {
        data: [
          {
            id: MENU_ITEM_ID,
            name_en: "Pizza",
            name_fr: "Pizza",
            price_cents: 1000,
            tax_rate_bps: null,
          },
        ],
        error: null,
      },
    ],
    menu_modifiers: [{ data: [], error: null }],
    orders: [{ data: { id: ORDER_ID, order_number: 7 }, error: null }],
    order_items: [{ data: { id: "line-1" }, error: null }],
  };
}

describe("public QR order session linking", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isTrustedHost.mockReturnValue(true);
    mocks.isSameOrigin.mockReturnValue(true);
    mocks.requestIpFromHeaders.mockReturnValue("127.0.0.1");
    mocks.requestProtocol.mockReturnValue("http");
    mocks.trustProxyHeaders.mockReturnValue(false);
    mocks.allowRequest.mockResolvedValue(true);
    mocks.checkOrderReplay.mockResolvedValue({ status: "none" });
    mocks.checkOrderTableEligibility.mockResolvedValue("ok");
    mocks.markOrderComplete.mockResolvedValue(true);
  });

  it("links the order to the open session before completion", async () => {
    mocks.linkOrderToOpenTableSession.mockResolvedValue("linked");
    mocks.adminRef.current = createAdminMock(healthyAdmin());

    const response = await POST(qrRequest());

    expect(response.status).toBe(201);
    expect(mocks.linkOrderToOpenTableSession).toHaveBeenCalledWith(
      RESTAURANT_ID,
      TABLE_ID,
      ORDER_ID,
    );
    expect(mocks.markOrderComplete).toHaveBeenCalledTimes(1);
    expect(
      mocks.adminRef.current?.calls.filter(
        (call) => call.table === "orders" && call.operations.some(([op]) => op === "delete"),
      ),
    ).toHaveLength(0);
  });

  it("returns an actionable seated-table error when no session is open", async () => {
    mocks.linkOrderToOpenTableSession.mockResolvedValue("noSession");
    const results = healthyAdmin();
    results.orders.push({ data: null, error: null });
    mocks.adminRef.current = createAdminMock(results);

    const response = await POST(qrRequest());

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "tableNotOccupied" });
    expect(mocks.markOrderComplete).not.toHaveBeenCalled();
    expect(
      mocks.adminRef.current?.calls.some(
        (call) => call.table === "orders" && call.operations.some(([op]) => op === "delete"),
      ),
    ).toBe(true);
  });

  it("keeps a real linking failure as an upstream error", async () => {
    mocks.linkOrderToOpenTableSession.mockResolvedValue("error");
    const results = healthyAdmin();
    results.orders.push({ data: null, error: null });
    mocks.adminRef.current = createAdminMock(results);

    const response = await POST(qrRequest());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "upstream" });
    expect(
      mocks.adminRef.current?.calls.some(
        (call) => call.table === "orders" && call.operations.some(([op]) => op === "delete"),
      ),
    ).toBe(true);
  });

  it("refuses an item whose core ingredient is out of stock", async () => {
    const results = healthyAdmin();
    results.menu_item_ingredients = [
      {
        data: [
          {
            id: "link-1",
            restaurant_id: RESTAURANT_ID,
            menu_item_id: MENU_ITEM_ID,
            inventory_item_id: "stock-1",
            quantity_required: 1,
            is_core: true,
          },
        ],
        error: null,
      },
    ];
    results.inventory_items = [
      { data: [{ id: "stock-1", quantity: 0, low_stock_threshold: 2 }], error: null },
    ];
    mocks.adminRef.current = createAdminMock(results);

    const response = await POST(qrRequest());

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalidItem" });
    expect(mocks.markOrderComplete).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";

type QueryResult = { data?: unknown; error?: unknown; count?: number | null };

function createServerMock(resultsByTable: Record<string, QueryResult>) {
  const gteCalls: Array<[string, string]> = [];
  const client = {
    from(table: string) {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "order", "limit"]) {
        query[method] = () => query;
      }
      query.gte = (...args: [string, string]) => {
        gteCalls.push(args);
        return query;
      };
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
  return { client, gteCalls };
}

const { clientRef } = vi.hoisted(() => ({
  clientRef: { current: null as ReturnType<typeof createServerMock> | null },
}));

vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

vi.mock("@/lib/auth/dal", () => ({
  requireSession: async () => ({
    role: "owner",
    restaurant: {
      id: TENANT_ID,
      name: "Test Diner",
      timezone: "America/Toronto",
      is_published: true,
    },
    user: { email: "owner@example.com", user_metadata: {} },
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => clientRef.current?.client,
}));

import DashboardPage from "@/app/(app)/dashboard/page";

function baseline(): Record<string, QueryResult> {
  return {
    orders: { data: [], error: null },
    inventory_items: { data: [], error: null },
    menu_items: { data: null, error: null, count: 2 },
    dining_tables: { data: null, error: null, count: 4 },
    memberships: { data: null, error: null, count: 2 },
  };
}

describe("dashboard load failures", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    "orders",
    "inventory_items",
    "menu_items",
    "dining_tables",
    "memberships",
  ])("shows a load error when the %s query fails", async (table) => {
    const results = baseline();
    results[table] = { data: null, error: { message: `${table} failed` } };
    clientRef.current = createServerMock(results);

    const element = (await DashboardPage()) as {
      props: { children?: unknown };
    };

    expect(element.props.children).toBe("loadError");
  });

  it("keeps the setup warning for a genuinely missing menu table", async () => {
    const results = baseline();
    results.menu_items = {
      data: null,
      error: { code: "42P01", message: "relation does not exist" },
    };
    clientRef.current = createServerMock(results);

    const element = (await DashboardPage()) as {
      props: { children?: unknown };
    };

    expect(element.props.children).not.toBe("loadError");
  });

  it("renders normally when every query succeeds", async () => {
    clientRef.current = createServerMock(baseline());

    const element = (await DashboardPage()) as {
      props: { children?: unknown };
    };

    expect(element.props.children).not.toBe("loadError");
  });

  it("starts today at the restaurant's local midnight", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T14:00:00.000Z"));
    clientRef.current = createServerMock(baseline());

    await DashboardPage();

    expect(clientRef.current.gteCalls[0]).toEqual([
      "created_at",
      "2026-11-28T05:00:00.000Z",
    ]);
  });
});

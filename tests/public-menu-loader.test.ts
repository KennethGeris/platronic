import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";

type QueryResult = { data?: unknown; error?: unknown };

function createAdminMock(resultsByTable: Record<string, QueryResult>) {
  const client = {
    from(table: string) {
      const query: Record<string, unknown> = {};
      for (const method of ["select", "eq", "neq", "order"]) {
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
  clientRef: { current: null as ReturnType<typeof createAdminMock> | null },
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => clientRef.current?.client,
}));

import { loadPublicMenu } from "@/lib/orders/public-menu";

function baseline(): Record<string, QueryResult> {
  return {
    restaurants: {
      data: {
        id: TENANT_ID,
        name: "Test Diner",
        address: "1 Main St",
        phone: null,
        timezone: "America/Toronto",
        default_tax_rate_bps: 500,
      },
      error: null,
    },
    dining_tables: {
      data: { id: TABLE_ID, label: "t1" },
      error: null,
    },
    menu_categories: { data: [], error: null },
    menu_items: { data: [], error: null },
  };
}

describe("loadPublicMenu", () => {
  beforeEach(() => {
    clientRef.current = null;
  });

  it("returns null for a genuinely missing restaurant", async () => {
    const results = baseline();
    results.restaurants = { data: null, error: null };
    clientRef.current = createAdminMock(results);

    await expect(loadPublicMenu("missing")).resolves.toBeNull();
  });

  it("returns null for a genuinely missing QR table", async () => {
    const results = baseline();
    results.dining_tables = { data: null, error: null };
    clientRef.current = createAdminMock(results);

    await expect(loadPublicMenu("test-diner", "bad-token")).resolves.toBeNull();
  });

  it.each([
    "restaurants",
    "dining_tables",
    "menu_categories",
    "menu_items",
  ])("throws when the %s query fails", async (table) => {
    const results = baseline();
    results[table] = { data: null, error: { message: `${table} failed` } };
    clientRef.current = createAdminMock(results);

    await expect(
      loadPublicMenu("test-diner", "valid-token"),
    ).rejects.toThrow(`${table} failed`);
  });

  it("returns a snapshot when every query succeeds", async () => {
    clientRef.current = createAdminMock(baseline());

    const snapshot = await loadPublicMenu("test-diner", "valid-token");

    expect(snapshot?.restaurant.id).toBe(TENANT_ID);
    expect(snapshot?.diningTable?.id).toBe(TABLE_ID);
    expect(snapshot?.categories).toEqual([]);
    expect(snapshot?.items).toEqual([]);
  });

  it("marks an item unavailable when a core ingredient is out of stock", async () => {
    const results = baseline();
    results.menu_items = {
      data: [
        {
          id: "item-1",
          category_id: null,
          name_en: "Burger",
          name_fr: "Burger",
          description_en: null,
          description_fr: null,
          price_cents: 1000,
          tax_rate_bps: null,
          is_available: true,
        },
      ],
      error: null,
    };
    results.menu_item_ingredients = {
      data: [
        {
          id: "link-1",
          restaurant_id: TENANT_ID,
          menu_item_id: "item-1",
          inventory_item_id: "stock-1",
          quantity_required: 1,
          is_core: true,
        },
      ],
      error: null,
    };
    results.inventory_items = {
      data: [
        { id: "stock-1", quantity: 0, low_stock_threshold: 2 },
      ],
      error: null,
    };
    clientRef.current = createAdminMock(results);

    const snapshot = await loadPublicMenu("test-diner", "valid-token");

    expect(snapshot?.items).toHaveLength(1);
    expect(snapshot?.items[0].isAvailable).toBe(false);
  });

  it("keeps an item available when stock is merely low", async () => {
    const results = baseline();
    results.menu_items = {
      data: [
        {
          id: "item-1",
          category_id: null,
          name_en: "Burger",
          name_fr: "Burger",
          description_en: null,
          description_fr: null,
          price_cents: 1000,
          tax_rate_bps: null,
          is_available: true,
        },
      ],
      error: null,
    };
    results.menu_item_ingredients = {
      data: [
        {
          id: "link-1",
          restaurant_id: TENANT_ID,
          menu_item_id: "item-1",
          inventory_item_id: "stock-1",
          quantity_required: 1,
          is_core: true,
        },
      ],
      error: null,
    };
    results.inventory_items = {
      data: [
        { id: "stock-1", quantity: 2, low_stock_threshold: 5 },
      ],
      error: null,
    };
    clientRef.current = createAdminMock(results);

    const snapshot = await loadPublicMenu("test-diner", "valid-token");

    expect(snapshot?.items[0].isAvailable).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { loadMenuStockAvailability } from "@/lib/inventory/menu-availability";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const ITEM_ID = "22222222-2222-4222-8222-222222222222";
const MODIFIER_ID = "33333333-3333-4333-8333-333333333333";
const STOCK_ID = "44444444-4444-4444-8444-444444444444";

type QueryResult = {
  data?: unknown;
  error?: { code?: string; message: string } | null;
};

function createClientMock(results: Record<string, QueryResult>) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      calls.push(table);
      const query: Record<string, unknown> = {};
      query.select = () => query;
      query.eq = () => query;
      query.then = (
        resolve: (value: QueryResult) => unknown,
        reject?: (reason?: unknown) => unknown,
      ) =>
        Promise.resolve(results[table] ?? { data: [], error: null }).then(
          resolve,
          reject,
        );
      return query;
    },
  };
  return { client, calls };
}

function inventory(quantity: number, threshold: number): QueryResult {
  return {
    data: [
      {
        id: STOCK_ID,
        quantity,
        low_stock_threshold: threshold,
      },
    ],
    error: null,
  };
}

describe("loadMenuStockAvailability", () => {
  it("fails soft when the link migration has not been applied", async () => {
    const { client } = createClientMock({
      menu_item_ingredients: {
        error: { code: "42P01", message: "relation does not exist" },
      },
      menu_modifier_ingredients: {
        error: { code: "42P01", message: "relation does not exist" },
      },
      inventory_items: inventory(0, 2),
    });

    const result = await loadMenuStockAvailability(
      client as never,
      TENANT_ID,
    );

    expect(result.unavailableItemIds.size).toBe(0);
    expect(result.unavailableModifierIds.size).toBe(0);
    expect(result.lowStockItemIds.size).toBe(0);
  });

  it("throws for genuine inventory failures", async () => {
    const { client } = createClientMock({
      inventory_items: { error: { message: "permission denied" } },
    });

    await expect(
      loadMenuStockAvailability(client as never, TENANT_ID),
    ).rejects.toThrow("permission denied");
  });

  it("blocks only a core item whose linked stock is below the requirement", async () => {
    const { client } = createClientMock({
      menu_item_ingredients: {
        data: [
          {
            id: "link-1",
            restaurant_id: TENANT_ID,
            menu_item_id: ITEM_ID,
            inventory_item_id: STOCK_ID,
            quantity_required: 2,
            is_core: true,
          },
        ],
      },
      inventory_items: inventory(1, 5),
    });

    const result = await loadMenuStockAvailability(
      client as never,
      TENANT_ID,
    );

    expect(result.unavailableItemIds.has(ITEM_ID)).toBe(true);
    expect(result.lowStockItemIds.has(ITEM_ID)).toBe(true);
  });

  it("keeps an item orderable when a non-core ingredient is out", async () => {
    const { client } = createClientMock({
      menu_item_ingredients: {
        data: [
          {
            id: "link-1",
            restaurant_id: TENANT_ID,
            menu_item_id: ITEM_ID,
            inventory_item_id: STOCK_ID,
            quantity_required: 1,
            is_core: false,
          },
        ],
      },
      inventory_items: inventory(0, 2),
    });

    const result = await loadMenuStockAvailability(
      client as never,
      TENANT_ID,
    );

    expect(result.unavailableItemIds.has(ITEM_ID)).toBe(false);
    expect(result.lowStockItemIds.has(ITEM_ID)).toBe(true);
  });

  it("treats the required quantity as available while stock is not below it", async () => {
    const { client } = createClientMock({
      menu_item_ingredients: {
        data: [
          {
            id: "link-1",
            restaurant_id: TENANT_ID,
            menu_item_id: ITEM_ID,
            inventory_item_id: STOCK_ID,
            quantity_required: "1.00",
            is_core: true,
          },
        ],
      },
      inventory_items: inventory(1, 0),
    });

    const result = await loadMenuStockAvailability(
      client as never,
      TENANT_ID,
    );

    expect(result.unavailableItemIds.has(ITEM_ID)).toBe(false);
    expect(result.lowStockItemIds.has(ITEM_ID)).toBe(false);
  });

  it("hides only the modifier whose linked ingredient is short", async () => {
    const { client } = createClientMock({
      menu_modifier_ingredients: {
        data: [
          {
            id: "modifier-link-1",
            restaurant_id: TENANT_ID,
            menu_modifier_id: MODIFIER_ID,
            inventory_item_id: STOCK_ID,
            quantity_required: 1,
          },
        ],
      },
      inventory_items: inventory(0, 3),
    });

    const result = await loadMenuStockAvailability(
      client as never,
      TENANT_ID,
    );

    expect(result.unavailableModifierIds.has(MODIFIER_ID)).toBe(true);
    expect(result.lowStockModifierIds.has(MODIFIER_ID)).toBe(true);
    expect(result.unavailableItemIds.size).toBe(0);
  });

  it("does not block on a link whose inventory row no longer exists", async () => {
    const { client } = createClientMock({
      menu_item_ingredients: {
        data: [
          {
            id: "link-1",
            restaurant_id: TENANT_ID,
            menu_item_id: ITEM_ID,
            inventory_item_id: "missing-stock",
            quantity_required: 1,
            is_core: true,
          },
        ],
      },
      inventory_items: inventory(1, 0),
    });

    const result = await loadMenuStockAvailability(
      client as never,
      TENANT_ID,
    );

    expect(result.unavailableItemIds.has(ITEM_ID)).toBe(false);
  });
});

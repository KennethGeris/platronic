import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isLowStock } from "@/lib/inventory/stock";
import type { Database } from "@/types/database";

/**
 * Migration 0026 added explicit item/modifier-to-inventory links. Until that
 * migration is applied the link queries fail soft, so the menu behaves exactly
 * as it did before: only the existing is_available/is_active flags matter.
 */
type Client = SupabaseClient<Database>;

export type MenuItemIngredientRow = {
  id: string;
  restaurant_id: string;
  menu_item_id: string;
  inventory_item_id: string;
  quantity_required: number;
  is_core: boolean;
};

export type MenuModifierIngredientRow = {
  id: string;
  restaurant_id: string;
  menu_modifier_id: string;
  inventory_item_id: string;
  quantity_required: number;
};

export type MenuIngredientLinks = {
  itemLinks: MenuItemIngredientRow[];
  modifierLinks: MenuModifierIngredientRow[];
};

export type InventoryStockRow = {
  id: string;
  quantity: number;
  low_stock_threshold: number;
};

export type MenuStockAvailability = {
  /** Core ingredient short => the whole menu item is unavailable. */
  unavailableItemIds: ReadonlySet<string>;
  /** Linked ingredient short => only this modifier is unavailable. */
  unavailableModifierIds: ReadonlySet<string>;
  /** Low stock is informational for staff and never disables anything. */
  lowStockItemIds: ReadonlySet<string>;
  lowStockModifierIds: ReadonlySet<string>;
};

type QueryError = { code?: string; message: string } | null;
type Row = Record<string, unknown>;

/** Narrow local view: 0026 tables are not in the generated Database type yet. */
type LinkClient = {
  from(table: string): {
    select(columns: string): {
      eq(column: string, value: string): PromiseLike<{
        data: Row[] | null;
        error: QueryError;
      }>;
    };
  };
};

function isMissingTable(error: NonNullable<QueryError>): boolean {
  const message = error.message.toLowerCase();
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    message.includes("does not exist") ||
    message.includes("could not find the table")
  );
}

async function readRows(
  client: LinkClient,
  table: string,
  tenantId: string,
): Promise<Row[]> {
  const { data, error } = await client
    .from(table)
    .select("*")
    .eq("restaurant_id", tenantId);
  if (error) {
    if (isMissingTable(error)) {
      return [];
    }
    throw new Error(error.message);
  }
  return Array.isArray(data) ? data : [];
}

function rowText(row: Row, key: string): string | null {
  const value = row[key];
  return typeof value === "string" ? value : null;
}

function rowNumber(row: Row, key: string): number | null {
  const value = row[key];
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function toItemIngredient(row: Row): MenuItemIngredientRow | null {
  const id = rowText(row, "id");
  const restaurantId = rowText(row, "restaurant_id");
  const menuItemId = rowText(row, "menu_item_id");
  const inventoryItemId = rowText(row, "inventory_item_id");
  const quantityRequired = rowNumber(row, "quantity_required");
  if (
    !id ||
    !restaurantId ||
    !menuItemId ||
    !inventoryItemId ||
    quantityRequired === null
  ) {
    return null;
  }
  return {
    id,
    restaurant_id: restaurantId,
    menu_item_id: menuItemId,
    inventory_item_id: inventoryItemId,
    quantity_required: quantityRequired,
    is_core: row.is_core === true,
  };
}

function toModifierIngredient(row: Row): MenuModifierIngredientRow | null {
  const id = rowText(row, "id");
  const restaurantId = rowText(row, "restaurant_id");
  const menuModifierId = rowText(row, "menu_modifier_id");
  const inventoryItemId = rowText(row, "inventory_item_id");
  const quantityRequired = rowNumber(row, "quantity_required");
  if (
    !id ||
    !restaurantId ||
    !menuModifierId ||
    !inventoryItemId ||
    quantityRequired === null
  ) {
    return null;
  }
  return {
    id,
    restaurant_id: restaurantId,
    menu_modifier_id: menuModifierId,
    inventory_item_id: inventoryItemId,
    quantity_required: quantityRequired,
  };
}

function toInventoryStock(row: Row): InventoryStockRow | null {
  const id = rowText(row, "id");
  const quantity = rowNumber(row, "quantity");
  const threshold = rowNumber(row, "low_stock_threshold");
  if (!id || quantity === null || threshold === null) {
    return null;
  }
  return { id, quantity, low_stock_threshold: threshold };
}

/** Staff-facing link editor data. Fails soft before migration 0026 is applied. */
export async function loadMenuIngredientLinks(
  client: Client,
  tenantId: string,
): Promise<MenuIngredientLinks> {
  const linkClient = client as unknown as LinkClient;
  const [itemRows, modifierRows] = await Promise.all([
    readRows(linkClient, "menu_item_ingredients", tenantId),
    readRows(linkClient, "menu_modifier_ingredients", tenantId),
  ]);

  return {
    itemLinks: itemRows
      .map(toItemIngredient)
      .filter((row): row is MenuItemIngredientRow => row !== null),
    modifierLinks: modifierRows
      .map(toModifierIngredient)
      .filter((row): row is MenuModifierIngredientRow => row !== null),
  };
}

/** Pure availability calculation shared by staff views and order validation. */
export function menuStockAvailabilityFromRows(
  links: MenuIngredientLinks,
  inventoryRows: readonly InventoryStockRow[],
): MenuStockAvailability {
  const stockById = new Map(inventoryRows.map((row) => [row.id, row]));

  const unavailableItemIds = new Set<string>();
  const unavailableModifierIds = new Set<string>();
  const lowStockItemIds = new Set<string>();
  const lowStockModifierIds = new Set<string>();

  for (const link of links.itemLinks) {
    const stock = stockById.get(link.inventory_item_id);
    if (!stock) {
      // A missing inventory row never hides an item; only an explicit link
      // with a real stock row can.
      continue;
    }
    if (isLowStock(stock.quantity, stock.low_stock_threshold)) {
      lowStockItemIds.add(link.menu_item_id);
    }
    if (
      link.is_core &&
      stock.quantity < link.quantity_required
    ) {
      unavailableItemIds.add(link.menu_item_id);
    }
  }

  for (const link of links.modifierLinks) {
    const stock = stockById.get(link.inventory_item_id);
    if (!stock) {
      continue;
    }
    if (isLowStock(stock.quantity, stock.low_stock_threshold)) {
      lowStockModifierIds.add(link.menu_modifier_id);
    }
    if (stock.quantity < link.quantity_required) {
      unavailableModifierIds.add(link.menu_modifier_id);
    }
  }

  return {
    unavailableItemIds,
    unavailableModifierIds,
    lowStockItemIds,
    lowStockModifierIds,
  };
}

export async function loadMenuStockAvailability(
  client: Client,
  tenantId: string,
): Promise<MenuStockAvailability> {
  const linkClient = client as unknown as LinkClient;
  const [links, inventoryRows] = await Promise.all([
    loadMenuIngredientLinks(client, tenantId),
    readRows(linkClient, "inventory_items", tenantId).then((rows) =>
      rows
        .map(toInventoryStock)
        .filter((row): row is InventoryStockRow => row !== null),
    ),
  ]);

  return menuStockAvailabilityFromRows(links, inventoryRows);
}

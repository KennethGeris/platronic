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

type Stock = { quantity: number; lowStockThreshold: number };

export async function loadMenuStockAvailability(
  client: Client,
  tenantId: string,
): Promise<MenuStockAvailability> {
  const linkClient = client as unknown as LinkClient;
  const [itemLinks, modifierLinks, inventoryRows] = await Promise.all([
    readRows(linkClient, "menu_item_ingredients", tenantId),
    readRows(linkClient, "menu_modifier_ingredients", tenantId),
    readRows(linkClient, "inventory_items", tenantId),
  ]);

  const stockById = new Map<string, Stock>();
  for (const row of inventoryRows) {
    const id = rowText(row, "id");
    const quantity = rowNumber(row, "quantity");
    const threshold = rowNumber(row, "low_stock_threshold");
    if (id && quantity !== null && threshold !== null) {
      stockById.set(id, { quantity, lowStockThreshold: threshold });
    }
  }

  const unavailableItemIds = new Set<string>();
  const unavailableModifierIds = new Set<string>();
  const lowStockItemIds = new Set<string>();
  const lowStockModifierIds = new Set<string>();

  for (const link of itemLinks) {
    const itemId = rowText(link, "menu_item_id");
    const stock = stockById.get(rowText(link, "inventory_item_id") ?? "");
    if (!itemId || !stock) {
      continue;
    }
    if (isLowStock(stock.quantity, stock.lowStockThreshold)) {
      lowStockItemIds.add(itemId);
    }
    // A missing inventory row never hides an item; only an explicit link with
    // a real stock row can. quantity_required is authoritative from the DB.
    if (
      link.is_core === true &&
      stock.quantity < (rowNumber(link, "quantity_required") ?? 1)
    ) {
      unavailableItemIds.add(itemId);
    }
  }

  for (const link of modifierLinks) {
    const modifierId = rowText(link, "menu_modifier_id");
    const stock = stockById.get(rowText(link, "inventory_item_id") ?? "");
    if (!modifierId || !stock) {
      continue;
    }
    if (isLowStock(stock.quantity, stock.lowStockThreshold)) {
      lowStockModifierIds.add(modifierId);
    }
    if (stock.quantity < (rowNumber(link, "quantity_required") ?? 1)) {
      unavailableModifierIds.add(modifierId);
    }
  }

  return {
    unavailableItemIds,
    unavailableModifierIds,
    lowStockItemIds,
    lowStockModifierIds,
  };
}

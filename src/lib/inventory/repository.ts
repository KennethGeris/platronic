import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { InventoryItemRow } from "@/types/database";
import type { InventoryItemInput } from "./schemas";

/**
 * Inventory is tenant-scoped by an explicit id from the active session.
 * Every write also filters by restaurant_id; RLS remains the backstop.
 */
export async function listInventory(tenantId: string): Promise<InventoryItemRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inventory_items")
    .select("*")
    .eq("restaurant_id", tenantId)
    .order("name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return data ?? [];
}

export async function inventoryItemBelongsToTenant(
  tenantId: string,
  id: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("inventory_items")
    .select("id")
    .eq("id", id)
    .eq("restaurant_id", tenantId)
    .maybeSingle();
  return !error && Boolean(data);
}

export async function insertInventoryItem(
  tenantId: string,
  input: InventoryItemInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("inventory_items").insert({
    restaurant_id: tenantId,
    name: input.name,
    unit: input.unit,
    quantity: input.quantity,
    low_stock_threshold: input.lowStockThreshold,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateInventoryItem(
  tenantId: string,
  id: string,
  input: InventoryItemInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("inventory_items")
    .update({
      name: input.name,
      unit: input.unit,
      quantity: input.quantity,
      low_stock_threshold: input.lowStockThreshold,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function deleteInventoryItem(
  tenantId: string,
  id: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("inventory_items")
    .delete()
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

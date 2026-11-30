import "server-only";

import { loadMenuStockAvailability } from "@/lib/inventory/menu-availability";
import { createClient } from "@/lib/supabase/server";
import type { DiningTableRow } from "@/types/database";
import { statusesForOrderView, type OrderListView } from "./filters";
import { paidCentsByOrder } from "./payment-balance";
import type { OrderableItem, OrderWithItems } from "./types";

export type { OrderableItem, OrderWithItems } from "./types";

export async function listOrders(
  tenantId: string,
  view: OrderListView = "active",
): Promise<OrderWithItems[]> {
  const supabase = await createClient();
  const statuses = statusesForOrderView(view);
  let query = supabase
    .from("orders")
    .select("*")
    .eq("restaurant_id", tenantId);
  if (statuses) {
    query = query.in("status", statuses);
  }
  const { data: orders, error } = await query
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(error.message);
  }
  if (!orders || orders.length === 0) {
    return [];
  }

  const ids = orders.map((order) => order.id);
  const [itemsResult, paymentsResult] = await Promise.all([
    supabase.from("order_items").select("*").in("order_id", ids),
    supabase
      .from("payments")
      .select("order_id,amount_cents,status")
      .eq("restaurant_id", tenantId)
      .in("order_id", ids)
      .eq("status", "completed"),
  ]);

  if (itemsResult.error) {
    throw new Error(itemsResult.error.message);
  }
  if (paymentsResult.error) {
    throw new Error(paymentsResult.error.message);
  }

  const paidByOrder = paidCentsByOrder(paymentsResult.data ?? []);

  return orders.map((order) => ({
    ...order,
    items: (itemsResult.data ?? []).filter(
      (item) => item.order_id === order.id,
    ),
    paid_cents: paidByOrder.get(order.id) ?? 0,
  }));
}

export async function listOrderCatalog(tenantId: string): Promise<{
  items: OrderableItem[];
  tables: DiningTableRow[];
}> {
  const supabase = await createClient();
  const [items, tables, availability] = await Promise.all([
    supabase
      .from("menu_items")
      .select("id,name_en,name_fr,price_cents,tax_rate_bps")
      .eq("restaurant_id", tenantId)
      .eq("is_active", true)
      .eq("is_available", true)
      .order("name_en", { ascending: true }),
    supabase
      .from("dining_tables")
      .select("*")
      .eq("restaurant_id", tenantId)
      .order("label", { ascending: true }),
    loadMenuStockAvailability(supabase, tenantId),
  ]);

  if (items.error) {
    throw new Error(items.error.message);
  }
  if (tables.error) {
    throw new Error(tables.error.message);
  }

  return {
    items: (items.data ?? []).filter(
      (item) => !availability.unavailableItemIds.has(item.id),
    ),
    tables: tables.data ?? [],
  };
}

import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { DiningTableRow } from "@/types/database";
import type { OrderableItem, OrderWithItems } from "./types";

export type { OrderableItem, OrderWithItems } from "./types";

export async function listOrders(tenantId: string): Promise<OrderWithItems[]> {
  const supabase = await createClient();
  const { data: orders, error } = await supabase
    .from("orders")
    .select("*")
    .eq("restaurant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    throw new Error(error.message);
  }
  if (!orders || orders.length === 0) {
    return [];
  }

  const ids = orders.map((order) => order.id);
  const { data: items, error: itemsError } = await supabase
    .from("order_items")
    .select("*")
    .in("order_id", ids);

  if (itemsError) {
    throw new Error(itemsError.message);
  }

  return orders.map((order) => ({
    ...order,
    items: (items ?? []).filter((item) => item.order_id === order.id),
  }));
}

export async function listOrderCatalog(tenantId: string): Promise<{
  items: OrderableItem[];
  tables: DiningTableRow[];
}> {
  const supabase = await createClient();
  const [items, tables] = await Promise.all([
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
  ]);

  if (items.error) {
    throw new Error(items.error.message);
  }
  if (tables.error) {
    throw new Error(tables.error.message);
  }

  return { items: items.data ?? [], tables: tables.data ?? [] };
}

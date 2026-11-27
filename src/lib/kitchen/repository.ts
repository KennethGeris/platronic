import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/types/database";
import { filterActiveKitchenOrders } from "./schemas";
import {
  ACTIVE_KITCHEN_STATUSES,
  type KitchenOrder,
  type KitchenSnapshot,
  type KitchenTargetStatus,
} from "./types";

/**
 * Every read is scoped by the tenant from `requireSession()`. Order items are
 * queried with order IDs already loaded under the tenant filter, and RLS plus
 * the tenant-scoped status RPC remain the final write boundary.
 */
export async function listKitchenOrders(
  tenantId: string,
): Promise<KitchenSnapshot> {
  const supabase = await createClient();
  const { data: orders, error } = await supabase
    .from("orders")
    .select(
      "id,restaurant_id,order_number,table_id,order_type,status,notes,customer_name,customer_phone,created_at,updated_at",
    )
    .eq("restaurant_id", tenantId)
    .in("status", [...ACTIVE_KITCHEN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    throw new Error(error.message);
  }

  const active = filterActiveKitchenOrders(orders ?? []);
  if (active.length === 0) {
    return { orders: [], tables: [] };
  }

  const orderIds = active.map((order) => order.id);
  const [itemsResult, tablesResult] = await Promise.all([
    supabase
      .from("order_items")
      .select("id,order_id,name_en,name_fr,quantity,notes")
      .eq("restaurant_id", tenantId)
      .in("order_id", orderIds),
    supabase
      .from("dining_tables")
      .select("id,restaurant_id,label")
      .eq("restaurant_id", tenantId),
  ]);

  if (itemsResult.error) {
    throw new Error(itemsResult.error.message);
  }
  if (tablesResult.error) {
    throw new Error(tablesResult.error.message);
  }

  const labels = new Map(
    (tablesResult.data ?? []).map((table) => [table.id, table.label]),
  );
  const items = itemsResult.data ?? [];

  const boardOrders: KitchenOrder[] = active.map((order) => ({
    ...order,
    tableLabel: order.table_id ? labels.get(order.table_id) ?? null : null,
    items: items.filter((item) => item.order_id === order.id),
  }));

  return {
    orders: boardOrders,
    tables: tablesResult.data ?? [],
  };
}

export async function getKitchenOrderStatus(
  tenantId: string,
  orderId: string,
): Promise<{ id: string; status: OrderStatus } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("orders")
    .select("id,status")
    .eq("id", orderId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

type OrderStatusRpcClient = {
  rpc(
    fn: "update_order_status",
    args: { p_order_id: string; p_status: OrderStatus },
  ): Promise<{ data: boolean | null; error: { message: string } | null }>;
};

/**
 * The database function re-checks role, current status, and the tenant before
 * writing, so a stale click cannot skip a station or change another tenant.
 */
export async function updateKitchenOrderStatus(
  _tenantId: string,
  orderId: string,
  _from: OrderStatus,
  to: KitchenTargetStatus,
): Promise<boolean> {
  const supabase = await createClient() as unknown as OrderStatusRpcClient;
  const { data, error } = await supabase.rpc("update_order_status", {
    p_order_id: orderId,
    p_status: to,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data === true;
}

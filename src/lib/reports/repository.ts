import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { ReportSource, ReportWindow } from "./types";

/**
 * Loads only rows for the active tenant. Order items are filtered by both the
 * tenant column and paid order IDs already loaded under the same tenant.
 */
export async function loadReportData(
  tenantId: string,
  window: ReportWindow,
): Promise<ReportSource> {
  const supabase = await createClient();
  const from = window.from.toISOString();
  const to = window.to.toISOString();

  const [ordersResult, paymentsResult, inventoryResult] = await Promise.all([
    supabase
      .from("orders")
      .select("id,status,tax_cents,total_cents,created_at")
      .eq("restaurant_id", tenantId)
      .gte("created_at", from)
      .lte("created_at", to),
    supabase
      .from("payments")
      .select("id,order_id,method,amount_cents,status,created_at")
      .eq("restaurant_id", tenantId)
      .gte("created_at", from)
      .lte("created_at", to),
    supabase
      .from("inventory_items")
      .select("id,name,quantity,low_stock_threshold,unit")
      .eq("restaurant_id", tenantId),
  ]);

  if (ordersResult.error) {
    throw new Error(ordersResult.error.message);
  }
  if (paymentsResult.error) {
    throw new Error(paymentsResult.error.message);
  }
  if (inventoryResult.error) {
    throw new Error(inventoryResult.error.message);
  }

  const orders = ordersResult.data ?? [];
  const paidOrderIds = orders
    .filter((order) => order.status === "paid")
    .map((order) => order.id);

  let orderItems: ReportSource["orderItems"] = [];
  if (paidOrderIds.length > 0) {
    const itemsResult = await supabase
      .from("order_items")
      .select(
        "id,order_id,menu_item_id,name_en,name_fr,quantity,line_total_cents",
      )
      .eq("restaurant_id", tenantId)
      .in("order_id", paidOrderIds);

    if (itemsResult.error) {
      throw new Error(itemsResult.error.message);
    }
    orderItems = itemsResult.data ?? [];
  }

  return {
    orders,
    payments: paymentsResult.data ?? [],
    orderItems,
    inventory: inventoryResult.data ?? [],
  };
}

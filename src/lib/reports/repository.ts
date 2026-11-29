import "server-only";

import { createClient } from "@/lib/supabase/server";
import { chunkIds, fetchAllPages } from "./pagination";
import type {
  ReportOrder,
  ReportOrderItem,
  ReportSource,
  ReportWindow,
} from "./types";

/**
 * Loads only rows for the active tenant. Order items are filtered by both the
 * tenant column and real order IDs already loaded under the same tenant.
 * Every query is page-walked so large restaurants are not silently truncated
 * by PostgREST's 1,000-row default limit.
 */
export async function loadReportData(
  tenantId: string,
  window: ReportWindow,
): Promise<ReportSource> {
  const supabase = await createClient();
  const from = window.from.toISOString();
  const to = window.to.toISOString();

  const [orders, inventory, tables, sessions, reservations] = await Promise.all(
    [
      fetchAllPages<ReportOrder>((pageFrom, pageTo) =>
        supabase
          .from("orders")
          .select("id,status,tax_cents,tip_cents,total_cents,created_at")
          .eq("restaurant_id", tenantId)
          .gte("created_at", from)
          .lte("created_at", to)
          .range(pageFrom, pageTo),
      ),
      fetchAllPages<ReportSource["inventory"][number]>((pageFrom, pageTo) =>
        supabase
          .from("inventory_items")
          .select("id,name,quantity,low_stock_threshold,unit")
          .eq("restaurant_id", tenantId)
          .range(pageFrom, pageTo),
      ),
      fetchAllPages<ReportSource["tables"][number]>((pageFrom, pageTo) =>
        supabase
          .from("dining_tables")
          .select("id,label,is_active")
          .eq("restaurant_id", tenantId)
          .range(pageFrom, pageTo),
      ),
      fetchAllPages<ReportSource["sessions"][number]>((pageFrom, pageTo) =>
        supabase
          .from("table_sessions")
          .select("id,table_id,opened_at,closed_at,status")
          .eq("restaurant_id", tenantId)
          .gte("opened_at", from)
          .lte("opened_at", to)
          .range(pageFrom, pageTo),
      ),
      fetchAllPages<ReportSource["reservations"][number]>(
        (pageFrom, pageTo) =>
          supabase
            .from("reservations")
            .select("id,table_id,reserved_at,status")
            .eq("restaurant_id", tenantId)
            .gte("reserved_at", from)
            .lte("reserved_at", to)
            .range(pageFrom, pageTo),
      ),
    ],
  );

  const countableOrderIds = orders
    .filter((order) =>
      ["placed", "preparing", "ready", "served", "paid"].includes(
        order.status ?? "",
      ),
    )
    .map((order) => order.id);

  // A tender can settle just after the report window closes. Tie payments to
  // the paid orders already selected for the window so gross sales always
  // reconcile with the method breakdown.
  const paidOrderIds = orders
    .filter((order) => order.status === "paid")
    .map((order) => order.id);
  const payments: ReportSource["payments"][number][] = [];
  for (const orderIdBatch of chunkIds(paidOrderIds)) {
    const batchPayments = await fetchAllPages<ReportSource["payments"][number]>(
      (pageFrom, pageTo) =>
        supabase
          .from("payments")
          .select("id,order_id,method,amount_cents,status,created_at")
          .eq("restaurant_id", tenantId)
          .in("order_id", orderIdBatch)
          .range(pageFrom, pageTo),
    );
    payments.push(...batchPayments);
  }

  const orderItems: ReportOrderItem[] = [];
  for (const orderIdBatch of chunkIds(countableOrderIds)) {
    const batchItems = await fetchAllPages<ReportOrderItem>(
      (pageFrom, pageTo) =>
        supabase
          .from("order_items")
          .select(
            "id,order_id,menu_item_id,name_en,name_fr,quantity,line_total_cents",
          )
          .eq("restaurant_id", tenantId)
          .in("order_id", orderIdBatch)
          .range(pageFrom, pageTo),
    );
    orderItems.push(...batchItems);
  }

  return {
    orders,
    payments,
    orderItems,
    inventory,
    tables,
    sessions,
    reservations,
  };
}

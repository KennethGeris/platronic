import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { getEffectivePosMode, getPosAdapter } from "@/lib/pos/adapter";
import { buildPosExportDocument } from "@/lib/pos/export";
import type { PosExportLineItem, PosOrderExport } from "@/lib/pos/types";
import { createClient } from "@/lib/supabase/server";
import type { PaymentMethod, PaymentStatus } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ORDER_LIMIT = 50;

type CompletedPayment = {
  order_id: string;
  created_at: string;
  method: PaymentMethod;
  provider_ref: string | null;
  amount_cents: number;
  status: PaymentStatus;
};

function jsonError(error: string, status: number) {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  let session: Awaited<ReturnType<typeof requireSession>>;
  try {
    session = await requireSession();
  } catch {
    // requireSession redirects unauthenticated users; API callers get a 401.
    return jsonError("unauthorized", 401);
  }

  // A disabled module must not be discoverable through the API either.
  if (!canAccessModule(session.role, "orders")) {
    return jsonError("not_found", 404);
  }
  if (!canManageRestaurant(session.role)) {
    return jsonError("forbidden", 403);
  }

  const tenantId = session.restaurant.id;
  const useFrenchNames = session.restaurant.default_locale === "fr";
  const posMode = getEffectivePosMode(session.restaurant.pos_mode);

  // Demo mode is a no-op adapter. Never build a real tenant export and label it
  // "demo"; that would leak paid order data from an endpoint intended to be off.
  if (posMode === "demo") {
    const result = await getPosAdapter(posMode).exportOrders([], {
      format: "json",
    });
    if (!result.ok) {
      return jsonError("upstream", 502);
    }
    return new Response(result.body, {
      headers: {
        "Cache-Control": "no-store",
        "Content-Type": result.contentType,
      },
    });
  }

  const supabase = await createClient();

  const { data: orders, error: ordersError } = await supabase
    .from("orders")
    .select(
      "id,restaurant_id,order_number,order_type,status,subtotal_cents,tax_cents,tip_cents,total_cents,notes,table_id,created_at",
    )
    .eq("restaurant_id", tenantId)
    .eq("status", "paid")
    .order("created_at", { ascending: false })
    .limit(ORDER_LIMIT);

  if (ordersError) {
    return jsonError("upstream", 502);
  }
  if (!orders || orders.length === 0) {
    return Response.json(
      buildPosExportDocument([], { format: "json" }, posMode),
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const orderIds = orders.map((order) => order.id);
  const [itemsResult, paymentsResult] = await Promise.all([
    supabase
      .from("order_items")
      .select(
        "id,order_id,menu_item_id,name_en,name_fr,unit_price_cents,quantity,line_total_cents,notes",
      )
      .eq("restaurant_id", tenantId)
      .in("order_id", orderIds)
      .order("created_at", { ascending: true }),
    supabase
      .from("payments")
      .select(
        "id,order_id,method,amount_cents,status,provider_ref,created_at",
      )
      .eq("restaurant_id", tenantId)
      .in("order_id", orderIds)
      .eq("status", "completed")
      .order("created_at", { ascending: false }),
  ]);

  if (itemsResult.error || paymentsResult.error) {
    return jsonError("upstream", 502);
  }

  const itemsByOrder = new Map<string, PosExportLineItem[]>();
  for (const item of itemsResult.data ?? []) {
    const line: PosExportLineItem = {
      id: item.id,
      name: useFrenchNames ? item.name_fr : item.name_en,
      sku: item.menu_item_id,
      quantity: item.quantity,
      unitPriceCents: item.unit_price_cents,
      lineTotalCents: item.line_total_cents,
      notes: item.notes,
    };
    const lines = itemsByOrder.get(item.order_id);
    if (lines) {
      lines.push(line);
    } else {
      itemsByOrder.set(item.order_id, [line]);
    }
  }

  const paymentsByOrder = new Map<string, CompletedPayment>();
  for (const payment of paymentsResult.data ?? []) {
    if (!paymentsByOrder.has(payment.order_id)) {
      paymentsByOrder.set(payment.order_id, payment);
    }
  }

  const tableIds = [
    ...new Set(
      orders
        .map((order) => order.table_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const tableLabels = new Map<string, string>();
  if (tableIds.length > 0) {
    const { data: tables, error: tablesError } = await supabase
      .from("dining_tables")
      .select("id,label")
      .eq("restaurant_id", tenantId)
      .in("id", tableIds);
    if (tablesError) {
      return jsonError("upstream", 502);
    }
    for (const table of tables ?? []) {
      tableLabels.set(table.id, table.label);
    }
  }

  const exportedOrders: PosOrderExport[] = [];
  for (const order of orders) {
    const payment = paymentsByOrder.get(order.id);
    if (!payment) {
      continue;
    }

    exportedOrders.push({
      orderId: order.id,
      orderNumber: order.order_number,
      restaurantId: order.restaurant_id,
      orderType: order.order_type,
      status: "paid",
      currency: "CAD",
      createdAt: order.created_at,
      paidAt: payment.created_at,
      tableId: order.table_id,
      tableLabel: order.table_id
        ? (tableLabels.get(order.table_id) ?? null)
        : null,
      subtotalCents: order.subtotal_cents,
      taxCents: order.tax_cents,
      tipCents: order.tip_cents ?? 0,
      totalCents: order.total_cents,
      notes: order.notes,
      payment: {
        method: payment.method,
        providerRef: payment.provider_ref,
        amountCents: payment.amount_cents,
        status: payment.status,
      },
      items: itemsByOrder.get(order.id) ?? [],
    });
  }

  return Response.json(
    buildPosExportDocument(
      exportedOrders,
      { format: "json" },
      posMode,
    ),
    { headers: { "Cache-Control": "no-store" } },
  );
}

import type { NextRequest } from "next/server";
import type { ErrorCode } from "@/lib/orders/public-errors";
import { calculateOrderTotals } from "@/lib/orders/pricing";
import { qrOrderSchema } from "@/lib/orders/schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 5;
const MAX_KEYS = 1_000;
const requestBuckets = new Map<string, number[]>();

/**
 * Per-instance guard against order spam. A shared store (for example Upstash)
 * should replace this before multi-instance production traffic; the authoritative
 * protections remain the table token, published check, and menu-scoped writes.
 */
function allowRequest(key: string): boolean {
  const now = Date.now();
  const recent = (requestBuckets.get(key) ?? []).filter(
    (timestamp) => now - timestamp < WINDOW_MS,
  );

  if (recent.length >= MAX_REQUESTS) {
    requestBuckets.set(key, recent);
    return false;
  }

  recent.push(now);
  requestBuckets.set(key, recent);

  if (requestBuckets.size > MAX_KEYS) {
    for (const [bucketKey, timestamps] of requestBuckets) {
      if (timestamps.every((timestamp) => now - timestamp >= WINDOW_MS)) {
        requestBuckets.delete(bucketKey);
      }
    }
  }

  return true;
}

function requestIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return (
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  );
}

/** Public QR posts come from the menu page itself, not from other origins. */
function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  try {
    return new URL(origin).host === request.nextUrl.host;
  } catch {
    return false;
  }
}

function errorResponse(code: ErrorCode, status: number) {
  return Response.json({ error: code }, { status });
}

type AdminClient = ReturnType<typeof createAdminClient>;
type QrOrderInput = ReturnType<typeof qrOrderSchema.parse>;

async function placeQrOrder(
  admin: AdminClient,
  input: QrOrderInput,
  restaurantId: string,
  tableId: string,
) {
  const quantities = new Map<string, number>();
  for (const item of input.items) {
    quantities.set(item.menuItemId, item.quantity);
  }

  const { data: menuRows, error: menuError } = await admin
    .from("menu_items")
    .select("id,name_en,name_fr,price_cents,tax_rate_bps")
    .eq("restaurant_id", restaurantId)
    .eq("is_active", true)
    .eq("is_available", true)
    .in("id", [...quantities.keys()]);

  if (menuError || !menuRows || menuRows.length !== quantities.size) {
    return errorResponse("invalidItem", 400);
  }

  const totals = calculateOrderTotals(
    menuRows.map((menuItem) => ({
      unitPriceCents: menuItem.price_cents,
      taxRateBps: menuItem.tax_rate_bps,
      quantity: quantities.get(menuItem.id) as number,
    })),
  );

  const { data: order, error: orderError } = await admin
    .from("orders")
    .insert({
      id: input.orderId,
      restaurant_id: restaurantId,
      table_id: tableId,
      order_type: "qr",
      status: "placed",
      subtotal_cents: totals.subtotalCents,
      tax_cents: totals.taxCents,
      total_cents: totals.totalCents,
      notes: input.notes || null,
      client_created_at: input.clientCreatedAt ?? new Date().toISOString(),
    })
    .select("id,order_number")
    .single();

  if (orderError) {
    if (orderError.code === "23505") {
      const { data: replay } = await admin
        .from("orders")
        .select("id,restaurant_id,order_number")
        .eq("id", input.orderId)
        .maybeSingle();
      if (replay?.restaurant_id === restaurantId) {
        return Response.json(
          {
            orderId: replay.id,
            orderNumber: replay.order_number,
            replayed: true,
          },
          { status: 200 },
        );
      }
    }
    return errorResponse("generic", 500);
  }

  const { error: itemsError } = await admin.from("order_items").insert(
    menuRows.map((menuItem) => {
      const quantity = quantities.get(menuItem.id) as number;
      return {
        order_id: order.id,
        menu_item_id: menuItem.id,
        name_en: menuItem.name_en,
        name_fr: menuItem.name_fr,
        unit_price_cents: menuItem.price_cents,
        quantity,
        line_total_cents: menuItem.price_cents * quantity,
      };
    }),
  );

  if (itemsError) {
    await admin.from("orders").delete().eq("id", order.id);
    return errorResponse("generic", 500);
  }

  return Response.json(
    { orderId: order.id, orderNumber: order.order_number, replayed: false },
    { status: 201 },
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) {
    return errorResponse("forbidden", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("invalidInput", 400);
  }

  const parsed = qrOrderSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse("invalidInput", 400);
  }

  const input = parsed.data;
  if (!allowRequest(`${input.tableToken}:${requestIp(request)}`)) {
    return errorResponse("rateLimited", 429);
  }

  const admin = createAdminClient();

  try {
    const { data: restaurant } = await admin
      .from("restaurants")
      .select("id")
      .eq("slug", input.slug)
      .eq("is_published", true)
      .maybeSingle();

    if (!restaurant) {
      return errorResponse("invalidTable", 404);
    }

    const { data: existing } = await admin
      .from("orders")
      .select("id,restaurant_id,order_number")
      .eq("id", input.orderId)
      .maybeSingle();

    if (existing) {
      if (existing.restaurant_id !== restaurant.id) {
        return errorResponse("conflict", 409);
      }
      return Response.json(
        {
          orderId: existing.id,
          orderNumber: existing.order_number,
          replayed: true,
        },
        { status: 200 },
      );
    }

    const { data: table } = await admin
      .from("dining_tables")
      .select("id")
      .eq("qr_token", input.tableToken)
      .eq("restaurant_id", restaurant.id)
      .maybeSingle();

    if (!table) {
      return errorResponse("invalidTable", 404);
    }

    return await placeQrOrder(admin, input, restaurant.id, table.id);
  } catch {
    return errorResponse("generic", 500);
  }
}

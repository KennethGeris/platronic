import { revalidatePath } from "next/cache";
import type { NextRequest } from "next/server";
import { localizedText } from "@/lib/i18n/localized";
import { loadMenuStockAvailability } from "@/lib/inventory/menu-availability";
import type { ErrorCode } from "@/lib/orders/public-errors";
import {
  checkOrderReplay,
  markOrderComplete,
  orderFingerprint,
} from "@/lib/orders/integrity";
import {
  calculateOrderTotalsWithTip,
  effectiveUnitPriceCents,
  resolveModifierSelections,
  resolveTaxRateBps,
} from "@/lib/orders/pricing";
import {
  isSameOrigin,
  isTrustedHost,
  requestIpFromHeaders,
  requestProtocol,
  trustProxyHeaders,
} from "@/lib/orders/public-request";
import {
  normalizePublicOrderBody,
  publicMenuQuerySchema,
  publicOrderSchema,
} from "@/lib/orders/schemas";
import {
  checkOrderTableEligibility,
  isOrderTableGuardError,
} from "@/lib/orders/table-eligibility";
import type {
  OrderItemModifierInsert,
  PublicMenuModifier,
  ResolvedModifier,
  ServerMenuModifier,
} from "@/lib/orders/types";
import {
  allowRequest,
  createPublicWriteRateLimitStore,
} from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { linkOrderToOpenTableSession } from "@/lib/table-sessions/repository";

export const runtime = "nodejs";

/** Rate-limit key is derived from trusted proxy headers, never from a body field. */
function rateLimitKey(request: NextRequest): string {
  return `public-order-ip:${requestIpFromHeaders(request.headers, trustProxyHeaders())}`;
}

/**
 * Browser GETs do not always send Origin, so reads reject only an explicitly
 * foreign origin or host. Writes require a confirmed same-origin, same-scheme
 * request.
 */
function isAllowedRead(request: NextRequest): boolean {
  if (!isTrustedHost(request.nextUrl.host)) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (!origin) {
    return true;
  }
  return isSameOrigin(
    origin,
    request.nextUrl.host,
    requestProtocol(request),
  );
}

function errorResponse(code: ErrorCode, status: number) {
  return Response.json({ error: code }, { status });
}

/** Keep staff surfaces fresh after any guest order. */
function revalidateOrderViews(): void {
  revalidatePath("/quick-start");
  revalidatePath("/dashboard");
  revalidatePath("/orders");
}

type AdminClient = ReturnType<typeof createAdminClient>;
type PublicOrderInput = ReturnType<typeof publicOrderSchema.parse>;

function toPublicModifier(modifier: ServerMenuModifier): PublicMenuModifier {
  return {
    id: modifier.id,
    menuItemId: modifier.menu_item_id,
    nameEn: modifier.name_en,
    nameFr: localizedText(modifier.name_en, modifier.name_fr, true),
    priceDeltaCents: modifier.price_delta_cents,
    isDefault: modifier.is_default,
    removeDeltaCents: modifier.remove_delta_cents,
  };
}

/** Migration 0007 is not in the generated Database type yet. */
type ModifierInsertAdmin = {
  from(table: "order_item_modifiers"): {
    insert(rows: OrderItemModifierInsert[]): Promise<{
      error: { message: string; code?: string } | null;
    }>;
  };
};

async function insertOrderItemModifierRows(
  admin: AdminClient,
  rows: OrderItemModifierInsert[],
): Promise<boolean> {
  if (rows.length === 0) {
    return true;
  }
  const table = admin as unknown as ModifierInsertAdmin;
  const { error } = await table.from("order_item_modifiers").insert(rows);
  return !error;
}

/**
 * Both guest pages load display-only modifier data here. The POST handler
 * below always re-reads and revalidates the same rows before pricing an order.
 */
export async function GET(request: NextRequest) {
  if (!isAllowedRead(request)) {
    return errorResponse("forbidden", 403);
  }

  const parsed = publicMenuQuerySchema.safeParse({
    slug: request.nextUrl.searchParams.get("slug") ?? "",
    scope: request.nextUrl.searchParams.get("scope") ?? undefined,
    tableToken: request.nextUrl.searchParams.get("tableToken") ?? undefined,
  });
  if (!parsed.success) {
    return errorResponse("invalidInput", 400);
  }
  if (
    !(await allowRequest(
      `public-menu:${parsed.data.scope}:${parsed.data.slug}:${rateLimitKey(request)}`,
    ))
  ) {
    return errorResponse("rateLimited", 429);
  }

  const admin = createAdminClient();

  try {
    const { data: restaurant } = await admin
      .from("restaurants")
      .select("id")
      .eq("slug", parsed.data.slug)
      .eq("is_published", true)
      .maybeSingle();
    if (!restaurant) {
      return errorResponse("invalidTable", 404);
    }

    if (parsed.data.scope === "qr") {
      const tableToken = parsed.data.tableToken;
      if (!tableToken) {
        return errorResponse("invalidInput", 400);
      }
      const { data: table } = await admin
        .from("dining_tables")
        .select("id")
        .eq("qr_token", tableToken)
        .eq("restaurant_id", restaurant.id)
        .neq("status", "inactive")
        .maybeSingle();
      if (!table) {
        return errorResponse("invalidTable", 404);
      }
    }

    const { data: modifiers, error } = await admin
      .from("menu_modifiers")
      .select(
        "id,restaurant_id,menu_item_id,name_en,name_fr,price_delta_cents,is_default,remove_delta_cents,is_active",
      )
      .eq("restaurant_id", restaurant.id)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });

    if (error || !modifiers) {
      return errorResponse("generic", 500);
    }

    // An out-of-stock linked ingredient hides only this choice; the parent
    // item stays orderable. Stock booleans are computed server-side.
    const availability = await loadMenuStockAvailability(
      admin,
      restaurant.id,
    );
    const visibleModifiers = modifiers.filter(
      (modifier) => !availability.unavailableModifierIds.has(modifier.id),
    );

    return Response.json(
      { modifiers: visibleModifiers.map(toPublicModifier) },
      { status: 200 },
    );
  } catch {
    return errorResponse("generic", 500);
  }
}

async function placePublicOrder(
  admin: AdminClient,
  input: PublicOrderInput,
  restaurantId: string,
  tableId: string | null,
  orderType: "qr" | "takeout",
  defaultTaxRateBps: number,
  fingerprint: string,
): Promise<Response> {
  const menuItemIds = [...new Set(input.items.map((item) => item.menuItemId))];
  const { data: menuRows, error: menuError } = await admin
    .from("menu_items")
    .select("id,name_en,name_fr,price_cents,tax_rate_bps")
    .eq("restaurant_id", restaurantId)
    .eq("is_active", true)
    .eq("is_available", true)
    .in("id", menuItemIds);

  if (menuError || !menuRows) {
    return errorResponse("invalidItem", 400);
  }

  const availability = await loadMenuStockAvailability(admin, restaurantId);
  const stockableMenuRows = menuRows.filter(
    (menuItem) => !availability.unavailableItemIds.has(menuItem.id),
  );
  if (stockableMenuRows.length !== menuItemIds.length) {
    return errorResponse("invalidItem", 400);
  }
  const menuById = new Map(
    stockableMenuRows.map((menuItem) => [menuItem.id, menuItem]),
  );

  // Never trust client prices: re-fetch active tenant modifiers and validate
  // every submitted ID against its menu item before calculating anything.
  const { data: modifierRows, error: modifierError } = await admin
    .from("menu_modifiers")
    .select(
      "id,restaurant_id,menu_item_id,name_en,name_fr,price_delta_cents,is_default,remove_delta_cents,is_active",
    )
    .eq("restaurant_id", restaurantId)
    .eq("is_active", true)
    .in("menu_item_id", menuItemIds);

  if (modifierError || !modifierRows) {
    return errorResponse("invalidItem", 400);
  }
  // Out-of-stock choices are omitted before pricing and snapshotting. This
  // also drops default-on ingredients that are currently unavailable.
  const stockableModifiers = modifierRows.filter(
    (modifier) => !availability.unavailableModifierIds.has(modifier.id),
  );
  const modifiersByItem = new Map<string, ServerMenuModifier[]>();
  for (const modifier of stockableModifiers) {
    const list = modifiersByItem.get(modifier.menu_item_id) ?? [];
    list.push(modifier);
    modifiersByItem.set(modifier.menu_item_id, list);
  }

  const pricedLines: {
    menuItem: (typeof menuRows)[number];
    quantity: number;
    modifiers: ResolvedModifier[];
    unitPriceCents: number;
  }[] = [];

  for (const item of input.items) {
    const menuItem = menuById.get(item.menuItemId);
    if (!menuItem) {
      return errorResponse("invalidItem", 400);
    }
    const resolution = resolveModifierSelections(
      item.modifierIds,
      item.removedModifierIds,
      modifiersByItem.get(item.menuItemId) ?? [],
      restaurantId,
      item.menuItemId,
    );
    if (!resolution.ok) {
      return errorResponse("invalidItem", 400);
    }

    let unitPriceCents: number;
    try {
      unitPriceCents = effectiveUnitPriceCents(
        menuItem.price_cents,
        resolution.deltaCents,
      );
    } catch {
      return errorResponse("invalidItem", 400);
    }

    pricedLines.push({
      menuItem,
      quantity: item.quantity,
      modifiers: resolution.modifiers,
      unitPriceCents,
    });
  }

  const totals = calculateOrderTotalsWithTip(
    pricedLines.map((line) => ({
      unitPriceCents: line.unitPriceCents,
      taxRateBps: resolveTaxRateBps(
        line.menuItem.tax_rate_bps,
        defaultTaxRateBps,
      ),
      quantity: line.quantity,
    })),
    input.tip,
  );

  const { data: order, error: orderError } = await admin
    .from("orders")
    .insert({
      id: input.orderId,
      restaurant_id: restaurantId,
      table_id: tableId,
      order_type: orderType,
      status: "placed",
      subtotal_cents: totals.subtotalCents,
      tax_cents: totals.taxCents,
      total_cents: totals.totalCents,
      // A no-tip ticket works even before migration 0022 is applied; the
      // database default supplies zero once the column exists.
      ...(totals.tipCents > 0 ? { tip_cents: totals.tipCents } : {}),
      notes: input.notes || null,
      customer_name: input.customerName ?? null,
      customer_email: input.customerEmail ?? null,
      customer_phone: input.customerPhone ?? null,
      client_created_at: input.clientCreatedAt ?? new Date().toISOString(),
    })
    .select("id,order_number")
    .single();

  if (orderError) {
    if (orderError.code === "23505") {
      const replay = await checkOrderReplay(
        admin,
        input.orderId,
        restaurantId,
        fingerprint,
      );
      if (replay.status === "owned") {
        return Response.json(
          {
            orderId: input.orderId,
            orderNumber: replay.orderNumber,
            replayed: true,
          },
          { status: 200 },
        );
      }
      if (replay.status === "foreign" || replay.status === "mismatch") {
        return errorResponse("conflict", 409);
      }
      if (replay.status === "error") {
        console.error("[public order] raced replay check failed", {
          orderId: input.orderId,
          message: replay.message,
        });
      }
    }
    console.error("[public order] insert failed", {
      orderId: input.orderId,
      code: orderError.code,
      message: orderError.message,
    });
    if (isOrderTableGuardError(orderError)) {
      return errorResponse("tableNotOccupied", 409);
    }
    return orderError.code === "23505"
      ? errorResponse("conflict", 409)
      : errorResponse("upstream", 500);
  }

  const insertedLines: {
    orderItemId: string;
    modifiers: ResolvedModifier[];
  }[] = [];

  for (const line of pricedLines) {
    const { data: insertedItem, error: itemError } = await admin
      .from("order_items")
      .insert({
        order_id: order.id,
        menu_item_id: line.menuItem.id,
        name_en: line.menuItem.name_en,
        name_fr: localizedText(
          line.menuItem.name_en,
          line.menuItem.name_fr,
          true,
        ),
        unit_price_cents: line.unitPriceCents,
        quantity: line.quantity,
        line_total_cents: line.unitPriceCents * line.quantity,
        notes: line.modifiers.map((modifier) => modifier.name_en).join(", ") || null,
      })
      .select("id")
      .single();

    if (itemError || !insertedItem) {
      console.error("[public order] item insert failed", {
        orderId: input.orderId,
        message: itemError?.message ?? "Missing inserted item",
      });
      await admin.from("orders").delete().eq("id", order.id);
      return errorResponse("upstream", 500);
    }
    insertedLines.push({
      orderItemId: insertedItem.id,
      modifiers: line.modifiers,
    });
  }

  const modifierRowsToInsert: OrderItemModifierInsert[] = insertedLines.flatMap(
    ({ orderItemId, modifiers }) =>
      modifiers.map((modifier) => ({
        restaurant_id: restaurantId,
        order_id: order.id,
        order_item_id: orderItemId,
        menu_modifier_id: modifier.id,
        name_en: modifier.name_en,
        name_fr: localizedText(modifier.name_en, modifier.name_fr, true),
        price_delta_cents: modifier.appliedDeltaCents,
      })),
  );

  if (!(await insertOrderItemModifierRows(admin, modifierRowsToInsert))) {
    console.error("[public order] modifier snapshot insert failed", {
      orderId: input.orderId,
    });
    await admin.from("orders").delete().eq("id", order.id);
    return errorResponse("upstream", 500);
  }

  // A QR ticket is part of the occupied table's visit. Fail closed if it
  // cannot be linked, otherwise the floor bill can close with this order
  // missing from its balance.
  if (tableId) {
    const sessionLink = await linkOrderToOpenTableSession(
      restaurantId,
      tableId,
      order.id,
    );
    if (sessionLink !== "linked") {
      const log = sessionLink === "noSession" ? console.warn : console.error;
      log("[public order] could not link table session", {
        orderId: input.orderId,
        tableId,
        status: sessionLink,
      });
      await admin.from("orders").delete().eq("id", order.id);
      // An occupied table without an open session is a staff action, not an
      // infrastructure outage. Keep the guest-facing message actionable.
      return sessionLink === "noSession"
        ? errorResponse("tableNotOccupied", 409)
        : errorResponse("upstream", 500);
    }
  }

  if (!(await markOrderComplete(admin, order.id, restaurantId, fingerprint))) {
    console.error("[public order] fingerprint completion failed", {
      orderId: input.orderId,
      hint: "Check that migration 0018 is applied",
    });
    await admin.from("orders").delete().eq("id", order.id);
    return errorResponse("upstream", 500);
  }

  revalidateOrderViews();
  return Response.json(
    { orderId: order.id, orderNumber: order.order_number, replayed: false },
    { status: 201 },
  );
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const trustProxy = trustProxyHeaders();
  if (
    !isTrustedHost(request.nextUrl.host) ||
    !origin ||
    !isSameOrigin(
      origin,
      request.nextUrl.host,
      requestProtocol(request, trustProxy),
    )
  ) {
    return errorResponse("forbidden", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("invalidInput", 400);
  }

  const parsed = publicOrderSchema.safeParse(normalizePublicOrderBody(body));
  if (!parsed.success) {
    return errorResponse("invalidInput", 400);
  }

  const input = parsed.data;
  // A public write must be attributable in production. Vercel and other
  // trusted edges overwrite X-Real-IP; without one, fail closed rather than
  // putting every anonymous caller in the same bucket.
  if (
    process.env.NODE_ENV === "production" &&
    requestIpFromHeaders(request.headers, trustProxy) === "unknown"
  ) {
    return errorResponse("forbidden", 403);
  }
  if (
    !(await allowRequest(
      `public-order:${input.orderType}:${rateLimitKey(request)}`,
      createPublicWriteRateLimitStore(),
    ))
  ) {
    return errorResponse("rateLimited", 429);
  }

  try {
    const admin = createAdminClient();

    const { data: restaurant } = await admin
      .from("restaurants")
      .select("id,default_tax_rate_bps")
      .eq("slug", input.slug)
      .eq("is_published", true)
      .maybeSingle();

    if (!restaurant) {
      return errorResponse("invalidTable", 404);
    }

    // A QR ticket must prove possession of a live table token. A takeout
    // ticket deliberately has no table ID at all.
    let tableId: string | null = null;
    if (input.orderType === "qr") {
      const { data: table } = await admin
        .from("dining_tables")
        .select("id")
        .eq("qr_token", input.tableToken)
        .eq("restaurant_id", restaurant.id)
        .neq("status", "inactive")
        .maybeSingle();

      if (!table) {
        return errorResponse("invalidTable", 404);
      }
      tableId = table.id;
    }

    const fingerprint = orderFingerprint({
      restaurantId: restaurant.id,
      tableId,
      orderType: input.orderType,
      notes: input.notes,
      clientCreatedAt: input.clientCreatedAt ?? null,
      customerName: input.customerName,
      customerEmail: input.customerEmail,
      customerPhone: input.customerPhone,
      tip: input.tip,
      items: input.items.map((item) => ({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        modifierIds: item.modifierIds,
        removedModifierIds: item.removedModifierIds,
      })),
    });

    const replay = await checkOrderReplay(
      admin,
      input.orderId,
      restaurant.id,
      fingerprint,
    );
    if (replay.status === "owned") {
      return Response.json(
        {
          orderId: input.orderId,
          orderNumber: replay.orderNumber,
          replayed: true,
        },
        { status: 200 },
      );
    }
    if (replay.status === "error") {
      console.error("[public orders POST] replay check failed", {
        orderId: input.orderId,
        message: replay.message,
      });
      return errorResponse("upstream", 500);
    }
    if (replay.status === "foreign" || replay.status === "mismatch") {
      return errorResponse("conflict", 409);
    }

    // A replay is already authoritative, so this runs only for genuinely new
    // tickets. Occupancy is re-read server-side, never from the guest form.
    if (tableId) {
      const eligibility = await checkOrderTableEligibility(
        admin,
        restaurant.id,
        tableId,
      );
      if (eligibility === "tableNotOccupied") {
        return errorResponse("tableNotOccupied", 409);
      }
      if (eligibility === "invalidTable") {
        return errorResponse("invalidTable", 404);
      }
    }

    return await placePublicOrder(
      admin,
      input,
      restaurant.id,
      tableId,
      input.orderType,
      restaurant.default_tax_rate_bps,
      fingerprint,
    );
  } catch (error) {
    console.error("[public orders POST] unexpected failure", {
      orderId: input.orderId,
      error,
    });
    return errorResponse("upstream", 500);
  }
}

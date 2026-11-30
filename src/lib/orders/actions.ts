"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth/dal";
import { canRecordPayments, canTakeOrders } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { localizedText } from "@/lib/i18n/localized";
import { loadMenuStockAvailability } from "@/lib/inventory/menu-availability";
import { listActiveMenuModifiers, listMenu } from "@/lib/menu/repository";
import {
  calculateOrderTotals,
  effectiveUnitPriceCents,
  MAX_MODIFIERS_PER_ITEM,
  resolveModifierSelections,
  resolveTaxRateBps,
} from "@/lib/orders/pricing";
import {
  checkOrderReplay,
  markOrderComplete,
  orderFingerprint,
} from "@/lib/orders/integrity";
import { canTransitionOrder } from "@/lib/orders/permissions";
import {
  clientCreatedAtSchema,
  decodeOrderItemRef,
  itemQuantitySchema,
  ORDER_ITEM_REF_SEPARATOR,
  optionalId,
  orderIdSchema,
  orderTypeSchema,
  paymentSchema,
  staffOrderStatusSchema,
} from "@/lib/orders/schemas";
import {
  checkOrderTableEligibility,
  isOrderTableGuardError,
  orderTableId,
} from "@/lib/orders/table-eligibility";
import { linkOrderToOpenTableSession } from "@/lib/table-sessions/repository";
import type {
  OrderItemModifierInsert,
  PublicMenuModifier,
  ResolvedModifier,
  ServerMenuModifier,
} from "@/lib/orders/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type {
  MenuCategoryRow,
  MenuItemRow,
  OrderStatus,
} from "@/types/database";

export type OrderFormState = {
  error?:
    | "invalidInput"
    | "forbidden"
    | "invalidTable"
    | "tableRequired"
    | "tableNotOccupied"
    | "invalidItem"
    | "invalidModifier"
    | "invalidStatus"
    | "upstream"
    | "generic";
  success?: boolean;
  orderId?: string;
};

const notesSchema = z.string().trim().max(500).default("");

type AdminClient = ReturnType<typeof createAdminClient>;

type OrderStatusRpcClient = {
  rpc(
    fn: "update_order_status",
    args: { p_order_id: string; p_status: OrderStatus },
  ): Promise<{ data: boolean | null; error: { message: string } | null }>;
};

type CounterPaymentRpcClient = {
  rpc(
    fn: "record_cash_payment",
    args: {
      p_order_id: string;
      p_payment_id: string;
      p_amount_cents: number;
      p_method: "cash" | "interac";
    },
  ): Promise<{
    data: { ok: boolean; error?: string } | null;
    error: { message: string } | null;
  }>;
};

type ParsedItemLine = {
  menuItemId: string;
  modifierIds: string[];
  removedModifierIds: string[];
  quantity: number;
};

/**
 * Staff forms keep the existing `item-<id>` quantity fields. Selected add-ons
 * and explicitly removed defaults are encoded in that field name (the offline
 * outbox shape); legacy clients may still send add-ons as repeated
 * `modifier-<itemId>` fields. Omission means "keep defaults", so no legacy
 * client can silently apply a removal discount. Every price is re-read below.
 */
function parseItemLines(formData: FormData): ParsedItemLine[] {
  const modifiersByItem = new Map<string, string[]>();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("modifier-")) {
      continue;
    }
    const itemResult = orderIdSchema.safeParse(key.slice("modifier-".length));
    const modifierResult = orderIdSchema.safeParse(value);
    if (!itemResult.success || !modifierResult.success) {
      continue;
    }
    const ids = modifiersByItem.get(itemResult.data) ?? [];
    if (ids.length < MAX_MODIFIERS_PER_ITEM) {
      ids.push(modifierResult.data);
      modifiersByItem.set(itemResult.data, ids);
    }
  }

  const lines = new Map<string, ParsedItemLine>();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("item-")) {
      continue;
    }

    const rawRef = key.slice("item-".length);
    const decoded = decodeOrderItemRef(rawRef);
    const encodedRef = rawRef.includes(ORDER_ITEM_REF_SEPARATOR);
    let menuItemId: string;
    let modifierIds: string[];
    let removedModifierIds: string[];
    if (encodedRef) {
      // Offline replays and the live form send IDs inside the item reference.
      if (!decoded) {
        continue;
      }
      menuItemId = decoded.menuItemId;
      modifierIds = decoded.modifierIds;
      removedModifierIds = decoded.removedModifierIds;
    } else if (orderIdSchema.safeParse(rawRef).success) {
      // Legacy clients may send plain item IDs plus `modifier-<itemId>` fields.
      menuItemId = rawRef;
      modifierIds = modifiersByItem.get(rawRef) ?? [];
      removedModifierIds = [];
    } else {
      continue;
    }

    const quantityResult = itemQuantitySchema.safeParse(value);
    if (!quantityResult.success || quantityResult.data < 1) {
      continue;
    }
    if (
      modifierIds.length + removedModifierIds.length >
      MAX_MODIFIERS_PER_ITEM
    ) {
      continue;
    }

    const lineKey = JSON.stringify([
      menuItemId,
      modifierIds,
      removedModifierIds,
    ]);
    lines.set(lineKey, {
      menuItemId,
      modifierIds,
      removedModifierIds,
      quantity: quantityResult.data,
    });
  }

  return [...lines.values()];
}

/** Migration 0007 is not in the generated Database type yet, so use a narrow local view. */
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

export async function createOrderAction(
  _previous: OrderFormState,
  formData: FormData,
): Promise<OrderFormState> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "orders") || !canTakeOrders(session.role)) {
    return { error: "forbidden" };
  }

  const idResult = optionalId.safeParse(
    formData.get("orderId") ?? formData.get("id") ?? "",
  );
  const restaurantScopeResult = optionalId.safeParse(
    formData.get("restaurantId") ?? "",
  );
  const typeResult = orderTypeSchema.safeParse(formData.get("orderType"));
  const tableResult = optionalId.safeParse(formData.get("tableId") ?? "");
  const notesResult = notesSchema.safeParse(formData.get("notes") ?? "");
  const clientCreatedAtResult = clientCreatedAtSchema.safeParse(
    formData.get("clientCreatedAt") ?? undefined,
  );
  const lines = parseItemLines(formData);

  if (
    !idResult.success ||
    !restaurantScopeResult.success ||
    !typeResult.success ||
    !tableResult.success ||
    !notesResult.success ||
    !clientCreatedAtResult.success ||
    lines.length === 0
  ) {
    return { error: "invalidInput" };
  }

  const tenantId = session.restaurant.id;
  const orderId = idResult.data ?? randomUUID();
  // A takeout ticket is never tied to a table. Discard a stale table ID from
  // an older/offline form before both validation and the idempotency hash.
  const tableId = orderTableId(typeResult.data, tableResult.data);
  if (typeResult.data === "dine_in" && !tableId) {
    return { error: "tableRequired" };
  }
  const fingerprint = orderFingerprint({
    restaurantId: tenantId,
    tableId,
    orderType: typeResult.data,
    notes: notesResult.data,
    clientCreatedAt: clientCreatedAtResult.data,
    items: lines.map((line) => ({
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      modifierIds: line.modifierIds,
      removedModifierIds: line.removedModifierIds,
    })),
  });

  // Queued writes carry the tenant they were created for. A replay after a
  // restaurant switch must never land in the newly active restaurant.
  if (
    restaurantScopeResult.data &&
    restaurantScopeResult.data !== tenantId
  ) {
    return { error: "forbidden" };
  }

  try {
    const admin = createAdminClient();

    // Check before any table/menu validation: a completed replay is already
    // authoritative, and its fingerprint proves the exact original intent.
    const replay = await checkOrderReplay(
      admin,
      orderId,
      tenantId,
      fingerprint,
    );
    if (replay.status === "owned") {
      revalidatePath("/orders");
      revalidatePath("/dashboard");
      revalidatePath("/reports");
      return { success: true, orderId };
    }
    if (replay.status === "foreign") {
      return { error: "forbidden" };
    }
    if (replay.status === "error") {
      console.error("[createOrderAction] replay check failed", {
        orderId,
        message: replay.message,
      });
      return { error: "upstream" };
    }
    if (replay.status === "mismatch") {
      return { error: "generic" };
    }

    if (tableId) {
      const eligibility = await checkOrderTableEligibility(
        admin,
        tenantId,
        tableId,
      );
      if (eligibility !== "ok") {
        return { error: eligibility };
      }
    }

    const menuItemIds = [...new Set(lines.map((line) => line.menuItemId))];
    const { data: menuRows, error: menuError } = await admin
      .from("menu_items")
      .select("id,name_en,name_fr,price_cents,tax_rate_bps")
      .eq("restaurant_id", tenantId)
      .eq("is_active", true)
      .eq("is_available", true)
      .in("id", menuItemIds);

    if (menuError || !menuRows) {
      return { error: "invalidItem" };
    }

    const availability = await loadMenuStockAvailability(admin, tenantId);
    const stockableMenuRows = menuRows.filter(
      (menuItem) => !availability.unavailableItemIds.has(menuItem.id),
    );
    if (stockableMenuRows.length !== menuItemIds.length) {
      return { error: "invalidItem" };
    }
    const menuById = new Map(
      stockableMenuRows.map((menuItem) => [menuItem.id, menuItem]),
    );
    if (menuItemIds.some((id) => !menuById.has(id))) {
      return { error: "invalidItem" };
    }

    // Re-read active modifiers for this tenant and these menu items. Any ID
    // that is inactive, foreign, or attached to another item is refused.
    const { data: modifierRows, error: modifierError } = await admin
      .from("menu_modifiers")
      .select(
        "id,restaurant_id,menu_item_id,name_en,name_fr,price_delta_cents,is_default,remove_delta_cents,is_active",
      )
      .eq("restaurant_id", tenantId)
      .eq("is_active", true)
      .in("menu_item_id", menuItemIds);

    if (modifierError || !modifierRows) {
      return { error: "invalidModifier" };
    }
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

    for (const line of lines) {
      const menuItem = menuById.get(line.menuItemId);
      if (!menuItem) {
        return { error: "invalidItem" };
      }
      const resolution = resolveModifierSelections(
        line.modifierIds,
        line.removedModifierIds,
        modifiersByItem.get(line.menuItemId) ?? [],
        tenantId,
        line.menuItemId,
      );
      if (!resolution.ok) {
        return { error: "invalidModifier" };
      }

      let unitPriceCents: number;
      try {
        unitPriceCents = effectiveUnitPriceCents(
          menuItem.price_cents,
          resolution.deltaCents,
        );
      } catch {
        return { error: "invalidItem" };
      }

      pricedLines.push({
        menuItem,
        quantity: line.quantity,
        modifiers: resolution.modifiers,
        unitPriceCents,
      });
    }

    const totals = calculateOrderTotals(
      pricedLines.map((line) => ({
        unitPriceCents: line.unitPriceCents,
        taxRateBps: resolveTaxRateBps(
          line.menuItem.tax_rate_bps,
          session.restaurant.default_tax_rate_bps,
        ),
        quantity: line.quantity,
      })),
    );

    const { error: orderError } = await admin.from("orders").insert({
      id: orderId,
      restaurant_id: tenantId,
      table_id: tableId,
      order_type: typeResult.data,
      status: "placed",
      subtotal_cents: totals.subtotalCents,
      tax_cents: totals.taxCents,
      total_cents: totals.totalCents,
      notes: notesResult.data || null,
      created_by: session.user.id,
      client_created_at: clientCreatedAtResult.data,
    });
    if (orderError) {
      // A concurrent replay can win the primary key race after the check above.
      if (orderError.code === "23505") {
        const raced = await checkOrderReplay(
          admin,
          orderId,
          tenantId,
          fingerprint,
        );
        if (raced.status === "owned") {
          revalidatePath("/orders");
          revalidatePath("/dashboard");
          revalidatePath("/reports");
          return { success: true, orderId };
        }
        if (raced.status === "foreign") {
          return { error: "forbidden" };
        }
        if (raced.status === "error") {
          console.error("[createOrderAction] raced replay check failed", {
            orderId,
            message: raced.message,
          });
        }
      }
      console.error("[createOrderAction] order insert failed", {
        orderId,
        code: orderError.code,
        message: orderError.message,
      });
      if (isOrderTableGuardError(orderError)) {
        return { error: "tableNotOccupied" };
      }
      return { error: orderError.code === "23505" ? "generic" : "upstream" };
    }

    const insertedLines: {
      orderItemId: string;
      modifiers: ResolvedModifier[];
    }[] = [];

    for (const line of pricedLines) {
      const { data: insertedItem, error: itemError } = await admin
        .from("order_items")
        .insert({
          order_id: orderId,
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
          notes:
            line.modifiers.map((modifier) => modifier.name_en).join(", ") || null,
        })
        .select("id")
        .single();

      if (itemError || !insertedItem) {
        console.error("[createOrderAction] order item insert failed", {
          orderId,
          message: itemError?.message ?? "Missing inserted item",
        });
        await admin.from("orders").delete().eq("id", orderId);
        return { error: "upstream" };
      }
      insertedLines.push({
        orderItemId: insertedItem.id,
        modifiers: line.modifiers,
      });
    }

    const modifierRowsToInsert: OrderItemModifierInsert[] = insertedLines.flatMap(
      ({ orderItemId, modifiers }) =>
        modifiers.map((modifier) => ({
          restaurant_id: tenantId,
          order_id: orderId,
          order_item_id: orderItemId,
          menu_modifier_id: modifier.id,
          name_en: modifier.name_en,
          name_fr: localizedText(modifier.name_en, modifier.name_fr, true),
          price_delta_cents: modifier.appliedDeltaCents,
        })),
    );

    if (!(await insertOrderItemModifierRows(admin, modifierRowsToInsert))) {
      console.error("[createOrderAction] modifier snapshot insert failed", {
        orderId,
      });
      await admin.from("orders").delete().eq("id", orderId);
      return { error: "upstream" };
    }
    // Offline replay may create the ticket after its table was seated. Link it
    // before writing the fingerprint so a failed link can be retried cleanly.
    if (tableId) {
      const sessionLink = await linkOrderToOpenTableSession(
        tenantId,
        tableId,
        orderId,
      );
      if (sessionLink === "error") {
        console.error("[createOrderAction] could not link dine-in order", {
          orderId,
          tableId,
        });
        await admin.from("orders").delete().eq("id", orderId);
        return { error: "upstream" };
      }
    }
    if (
      !(await markOrderComplete(admin, orderId, tenantId, fingerprint))
    ) {
      console.error("[createOrderAction] fingerprint completion failed", {
        orderId,
        hint: "Check that migration 0018 is applied",
      });
      await admin.from("orders").delete().eq("id", orderId);
      return { error: "upstream" };
    }

    revalidatePath("/orders");
    revalidatePath("/dashboard");
    revalidatePath("/reports");
    return { success: true, orderId };
  } catch (error) {
    console.error("[createOrderAction] unexpected failure", { orderId, error });
    return { error: "upstream" };
  }
}

export async function updateOrderStatusAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "orders")) {
    return;
  }

  const idResult = orderIdSchema.safeParse(formData.get("id"));
  const statusResult = staffOrderStatusSchema.safeParse(formData.get("status"));
  if (!idResult.success || !statusResult.success) {
    return;
  }

  const supabase = await createClient();
  const { data: order } = await supabase
    .from("orders")
    .select("status")
    .eq("id", idResult.data)
    .eq("restaurant_id", session.restaurant.id)
    .maybeSingle();

  if (!order || !canTransitionOrder(session.role, order.status, statusResult.data)) {
    return;
  }

  // The RPC repeats the role and current-status checks atomically and writes
  // an audit row. Direct PostgREST updates are revoked in migration 0008.
  const { data: updated, error } = await (
    supabase as unknown as OrderStatusRpcClient
  ).rpc("update_order_status", {
    p_order_id: idResult.data,
    p_status: statusResult.data as OrderStatus,
  });
  if (!error && updated === true) {
    revalidatePath("/orders");
    revalidatePath("/dashboard");
    revalidatePath("/reports");
  }
}

export async function recordCashPaymentAction(
  _previous: OrderFormState,
  formData: FormData,
): Promise<OrderFormState> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "orders") ||
    !canRecordPayments(session.role)
  ) {
    return { error: "forbidden" };
  }

  const parsed = paymentSchema.safeParse({
    orderId: formData.get("orderId"),
    paymentId: formData.get("paymentId"),
    method: formData.get("method") ?? "cash",
    amount: formData.get("amount"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  const enabledMethods = session.restaurant.payment_methods_enabled ?? [
    "cash",
    "interac",
  ];
  if (!enabledMethods.includes(parsed.data.method)) {
    return { error: "invalidInput" };
  }

  // The RPC locks the order, enforces idempotency and the outstanding balance,
  // inserts the tender, and promotes the order in one transaction. A direct
  // payments INSERT would race under two simultaneous submissions.
  const paymentId = parsed.data.paymentId ?? randomUUID();
  const supabase = await createClient();
  const { data, error } = await (
    supabase as unknown as CounterPaymentRpcClient
  ).rpc("record_cash_payment", {
    p_order_id: parsed.data.orderId,
    p_payment_id: paymentId,
    p_amount_cents: parsed.data.amount,
    p_method: parsed.data.method,
  });

  if (error) {
    return { error: "generic" };
  }
  if (!data?.ok) {
    if (data?.error === "forbidden") {
      return { error: "forbidden" };
    }
    if (data?.error === "invalidStatus") {
      return { error: "invalidStatus" };
    }
    return { error: "invalidInput" };
  }

  revalidatePath("/orders");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  // The floor bill is computed from this tender too; without this the next
  // navigation could render a stale server snapshot.
  revalidatePath("/floor");
  return { success: true };
}

/** Used only to label client-generated outbox rows with the active tenant. */
export async function getActiveRestaurantIdAction(): Promise<string> {
  const session = await requireSession();
  return session.restaurant.id;
}

/**
 * Server-authoritative menu snapshot for offline display. The client may keep
 * a copy in IndexedDB, but it can only be refreshed through this action and
 * only for the restaurant in the current session.
 */
export async function fetchMenuSnapshotAction(
  restaurantId: string,
): Promise<{
  categories: MenuCategoryRow[];
  items: MenuItemRow[];
  modifiers: PublicMenuModifier[];
}> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "orders") ||
    session.restaurant.id !== restaurantId
  ) {
    throw new Error("forbidden");
  }

  const [menu, modifiers] = await Promise.all([
    listMenu(session.restaurant.id),
    listActiveMenuModifiers(session.restaurant.id),
  ]);
  return {
    ...menu,
    modifiers: modifiers.map((modifier) => ({
      id: modifier.id,
      menuItemId: modifier.menu_item_id,
      nameEn: modifier.name_en,
      nameFr: localizedText(modifier.name_en, modifier.name_fr, true),
      priceDeltaCents: modifier.price_delta_cents,
      isDefault: modifier.is_default,
      removeDeltaCents: modifier.remove_delta_cents,
    })),
  };
}

/** Active, tenant-scoped modifiers for the staff order form. */
export async function fetchActiveModifiersAction(): Promise<PublicMenuModifier[]> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "orders") ||
    !canTakeOrders(session.role)
  ) {
    throw new Error("forbidden");
  }

  const admin = createAdminClient();
  const [modifiers, availability] = await Promise.all([
    listActiveMenuModifiers(session.restaurant.id),
    loadMenuStockAvailability(admin, session.restaurant.id),
  ]);
  return modifiers
    .filter((modifier) => !availability.unavailableModifierIds.has(modifier.id))
    .map((modifier) => ({
      id: modifier.id,
      menuItemId: modifier.menu_item_id,
      nameEn: modifier.name_en,
      nameFr: localizedText(modifier.name_en, modifier.name_fr, true),
      priceDeltaCents: modifier.price_delta_cents,
      isDefault: modifier.is_default,
      removeDeltaCents: modifier.remove_delta_cents,
    }));
}

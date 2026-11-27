"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth/dal";
import { canRecordPayments, canTakeOrders } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { calculateOrderTotals } from "@/lib/orders/pricing";
import { canTransitionOrder } from "@/lib/orders/permissions";
import {
  itemQuantitySchema,
  optionalId,
  orderIdSchema,
  orderTypeSchema,
  paymentSchema,
  statusSchema,
} from "@/lib/orders/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { OrderStatus } from "@/types/database";

export type OrderFormState = {
  error?:
    | "invalidInput"
    | "forbidden"
    | "invalidTable"
    | "invalidItem"
    | "invalidStatus"
    | "generic";
  success?: boolean;
  orderId?: string;
};

const notesSchema = z.string().trim().max(500).default("");

function parseQuantities(formData: FormData): Map<string, number> {
  const quantities = new Map<string, number>();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("item-")) {
      continue;
    }
    const idResult = orderIdSchema.safeParse(key.slice(5));
    const quantityResult = itemQuantitySchema.safeParse(value);
    if (idResult.success && quantityResult.success && quantityResult.data > 0) {
      quantities.set(idResult.data, quantityResult.data);
    }
  }
  return quantities;
}

export async function createOrderAction(
  _previous: OrderFormState,
  formData: FormData,
): Promise<OrderFormState> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "orders") || !canTakeOrders(session.role)) {
    return { error: "forbidden" };
  }

  const idResult = optionalId.safeParse(formData.get("id") ?? "");
  const typeResult = orderTypeSchema.safeParse(formData.get("orderType"));
  const tableResult = optionalId.safeParse(formData.get("tableId") ?? "");
  const notesResult = notesSchema.safeParse(formData.get("notes") ?? "");
  const quantities = parseQuantities(formData);

  if (
    !idResult.success ||
    !typeResult.success ||
    !tableResult.success ||
    !notesResult.success ||
    quantities.size === 0
  ) {
    return { error: "invalidInput" };
  }

  const tenantId = session.restaurant.id;
  const orderId = idResult.data ?? randomUUID();
  const tableId = tableResult.data;

  try {
    const admin = createAdminClient();

    if (tableId) {
      const { data: table } = await admin
        .from("dining_tables")
        .select("id")
        .eq("id", tableId)
        .eq("restaurant_id", tenantId)
        .maybeSingle();
      if (!table) {
        return { error: "invalidTable" };
      }
    }

    const { data: menuRows, error: menuError } = await admin
      .from("menu_items")
      .select("id,name_en,name_fr,price_cents,tax_rate_bps")
      .eq("restaurant_id", tenantId)
      .eq("is_active", true)
      .eq("is_available", true)
      .in("id", [...quantities.keys()]);

    if (menuError || !menuRows || menuRows.length !== quantities.size) {
      return { error: "invalidItem" };
    }

    const lines = menuRows.map((menuItem) => ({
      menuItem,
      quantity: quantities.get(menuItem.id) as number,
    }));
    const totals = calculateOrderTotals(
      lines.map(({ menuItem, quantity }) => ({
        unitPriceCents: menuItem.price_cents,
        taxRateBps: menuItem.tax_rate_bps,
        quantity,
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
    });
    if (orderError) {
      return { error: "generic" };
    }

    const { error: itemsError } = await admin.from("order_items").insert(
      lines.map(({ menuItem, quantity }) => ({
        order_id: orderId,
        menu_item_id: menuItem.id,
        name_en: menuItem.name_en,
        name_fr: menuItem.name_fr,
        unit_price_cents: menuItem.price_cents,
        quantity,
        line_total_cents: menuItem.price_cents * quantity,
      })),
    );

    if (itemsError) {
      // Avoid leaving a totals-only order if the second write fails.
      await admin.from("orders").delete().eq("id", orderId);
      return { error: "generic" };
    }

    revalidatePath("/orders");
    revalidatePath("/dashboard");
    return { success: true, orderId };
  } catch {
    return { error: "generic" };
  }
}

export async function updateOrderStatusAction(formData: FormData): Promise<void> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "orders")) {
    return;
  }

  const idResult = orderIdSchema.safeParse(formData.get("id"));
  const statusResult = statusSchema.safeParse(formData.get("status"));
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

  const { error } = await supabase
    .from("orders")
    .update({ status: statusResult.data as OrderStatus, updated_at: new Date().toISOString() })
    .eq("id", idResult.data)
    .eq("restaurant_id", session.restaurant.id);
  if (!error) {
    revalidatePath("/orders");
    revalidatePath("/dashboard");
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
    amount: formData.get("amount"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  const supabase = await createClient();
  const { data: order } = await supabase
    .from("orders")
    .select("id,total_cents,status")
    .eq("id", parsed.data.orderId)
    .eq("restaurant_id", session.restaurant.id)
    .maybeSingle();

  if (!order || order.status === "paid" || order.status === "cancelled") {
    return { error: "invalidStatus" };
  }

  const { error: paymentError } = await supabase.from("payments").insert({
    restaurant_id: session.restaurant.id,
    order_id: order.id,
    method: "cash",
    amount_cents: parsed.data.amount,
    status: "completed",
    created_by: session.user.id,
  });
  if (paymentError) {
    return { error: "generic" };
  }

  if (parsed.data.amount >= order.total_cents) {
    const { error: updateError } = await supabase
      .from("orders")
      .update({ status: "paid", updated_at: new Date().toISOString() })
      .eq("id", order.id)
      .eq("restaurant_id", session.restaurant.id);
    if (updateError) {
      return { error: "generic" };
    }
  }

  revalidatePath("/orders");
  revalidatePath("/dashboard");
  return { success: true };
}

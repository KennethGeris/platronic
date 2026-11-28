import "server-only";

import { createHash } from "node:crypto";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  normalizeTipSelection,
  type TipSelection,
} from "./tips";

type AdminClient = ReturnType<typeof createAdminClient>;

type FingerprintItem = {
  menuItemId: string;
  quantity: number;
  modifierIds: readonly string[];
  removedModifierIds: readonly string[];
};

/**
 * Client intent for idempotency. Prices, taxes, and default-on choices are
 * deliberately absent: they are resolved server-side and may legitimately
 * change between the first attempt and an offline replay.
 */
export type OrderFingerprintInput = {
  restaurantId: string;
  tableId: string | null;
  orderType: string;
  notes: string | null;
  clientCreatedAt: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  tip?: TipSelection;
  items: readonly FingerprintItem[];
};

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function compareItems(left: FingerprintItem, right: FingerprintItem): number {
  const byItem = compareText(left.menuItemId, right.menuItemId);
  if (byItem !== 0) return byItem;
  if (left.quantity !== right.quantity) return left.quantity - right.quantity;

  const byModifiers = compareText(
    JSON.stringify([...left.modifierIds].sort()),
    JSON.stringify([...right.modifierIds].sort()),
  );
  if (byModifiers !== 0) return byModifiers;
  return compareText(
    JSON.stringify([...left.removedModifierIds].sort()),
    JSON.stringify([...right.removedModifierIds].sort()),
  );
}

/**
 * Stable SHA-256 of the canonical request. The order ID is the lookup key, so
 * it is not hashed; every other authority-bearing choice is. Sorting makes an
 * identical cart submitted in another order replay cleanly.
 */
export function orderFingerprint(input: OrderFingerprintInput): string {
  const tip = input.tip ? normalizeTipSelection(input.tip) : null;
  if (input.tip && !tip) {
    throw new Error("Invalid tip selection");
  }
  const canonical = {
    restaurantId: input.restaurantId,
    tableId: input.tableId,
    orderType: input.orderType,
    notes: input.notes?.trim() ?? "",
    clientCreatedAt: input.clientCreatedAt,
    customerName: input.customerName?.trim() ?? null,
    customerEmail: input.customerEmail?.trim() ?? null,
    customerPhone: input.customerPhone?.trim() ?? null,
    // Omit no-tip requests so pre-tip fingerprints remain replayable.
    ...(tip && tip.mode !== "none" ? { tip } : {}),
    items: input.items
      .map((item) => ({
        menuItemId: item.menuItemId,
        quantity: item.quantity,
        modifierIds: [...item.modifierIds].sort(),
        removedModifierIds: [...item.removedModifierIds].sort(),
      }))
      .sort(compareItems),
  };

  return createHash("sha256")
    .update(JSON.stringify(canonical))
    .digest("hex");
}

export type ReplayResult =
  | { status: "absent" }
  | { status: "foreign" | "mismatch" }
  | { status: "error"; message?: string }
  | { status: "owned"; orderNumber: number };

/**
 * A duplicate order id is authoritative only when the stored fingerprint
 * matches the complete request. NULL means a legacy order or a write that
 * failed before all ticket rows were stored; both fail closed.
 */
export async function checkOrderReplay(
  admin: AdminClient,
  orderId: string,
  tenantId: string,
  fingerprint: string,
): Promise<ReplayResult> {
  const { data, error } = await admin
    .from("orders")
    .select("id,restaurant_id,order_number,idempotency_fingerprint")
    .eq("id", orderId)
    .maybeSingle();

  if (error || !data) {
    return error
      ? { status: "error", message: error.message }
      : { status: "absent" };
  }
  if (data.restaurant_id !== tenantId) {
    return { status: "foreign" };
  }
  if (data.idempotency_fingerprint !== fingerprint) {
    return { status: "mismatch" };
  }
  return { status: "owned", orderNumber: data.order_number };
}

/**
 * The fingerprint is written only after the order items and modifiers exist.
 * A crash before this point leaves a NULL marker, so a retry cannot report an
 * incomplete ticket as a successful replay.
 */
export async function markOrderComplete(
  admin: AdminClient,
  orderId: string,
  tenantId: string,
  fingerprint: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("orders")
    .update({ idempotency_fingerprint: fingerprint })
    .eq("id", orderId)
    .eq("restaurant_id", tenantId)
    .is("idempotency_fingerprint", null)
    .select("id")
    .maybeSingle();

  return !error && data?.id === orderId;
}

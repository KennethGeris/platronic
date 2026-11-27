"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/dal";
import { canAccessModule } from "@/lib/modules/access";
import {
  getKitchenOrderStatus,
  listKitchenOrders,
  updateKitchenOrderStatus,
} from "./repository";
import { canKitchenTransition, kitchenTransitionSchema } from "./schemas";
import type { KitchenSnapshot } from "./types";

export type KitchenActionState = {
  error?: "invalidInput" | "forbidden" | "invalidStatus" | "conflict" | "generic";
  success?: boolean;
};

/** Server-authoritative refresh used by realtime events and the manual button. */
export async function fetchKitchenSnapshotAction(): Promise<KitchenSnapshot> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "kitchen")) {
    throw new Error("forbidden");
  }
  return listKitchenOrders(session.restaurant.id);
}

/**
 * Only the placed -> preparing -> ready -> served path is accepted. Cancelling
 * stays manager/owner-only in the existing orders UI and is not exposed here.
 */
export async function updateKitchenOrderStatusAction(
  _previous: KitchenActionState,
  formData: FormData,
): Promise<KitchenActionState> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "kitchen")) {
    return { error: "forbidden" };
  }

  const parsed = kitchenTransitionSchema.safeParse({
    orderId: formData.get("orderId"),
    status: formData.get("status"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  const { orderId, status } = parsed.data;

  let current;
  try {
    current = await getKitchenOrderStatus(session.restaurant.id, orderId);
  } catch {
    return { error: "generic" };
  }
  if (!current) {
    return { error: "forbidden" };
  }
  if (!canKitchenTransition(session.role, current.status, status)) {
    return { error: "invalidStatus" };
  }

  try {
    const updated = await updateKitchenOrderStatus(
      session.restaurant.id,
      orderId,
      current.status,
      status,
    );
    if (!updated) {
      return { error: "conflict" };
    }
  } catch {
    return { error: "generic" };
  }

  revalidatePath("/kitchen");
  return { success: true };
}

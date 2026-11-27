"use server";

import { revalidatePath } from "next/cache";
import { requireSession, type ActiveSession } from "@/lib/auth/dal";
import { canManageInventory, canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  deleteInventoryItem,
  insertInventoryItem,
  updateInventoryItem,
} from "@/lib/inventory/repository";
import {
  inventoryIdSchema,
  inventoryItemSchema,
} from "@/lib/inventory/schemas";

export type InventoryFormState = {
  error?: "invalidInput" | "forbidden" | "generic";
  success?: boolean;
};

async function requireInventoryEditor(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "inventory") ||
    !canManageInventory(session.role)
  ) {
    return null;
  }
  return session;
}

function formValues(formData: FormData) {
  return {
    name: formData.get("name"),
    unit: formData.get("unit") ?? "unit",
    quantity: formData.get("quantity") ?? "0",
    lowStockThreshold: formData.get("lowStockThreshold") ?? "0",
  };
}

export async function createInventoryItemAction(
  _previous: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  const session = await requireInventoryEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = inventoryItemSchema.safeParse(formValues(formData));
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await insertInventoryItem(session.restaurant.id, parsed.data);
    revalidatePath("/inventory");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function updateInventoryItemAction(
  _previous: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  const session = await requireInventoryEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = inventoryIdSchema.safeParse(formData.get("id"));
  const parsed = inventoryItemSchema.safeParse(formValues(formData));
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await updateInventoryItem(session.restaurant.id, idResult.data, parsed.data);
    revalidatePath("/inventory");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function deleteInventoryItemAction(formData: FormData): Promise<void> {
  const session = await requireInventoryEditor();
  if (!session || !canManageRestaurant(session.role)) {
    return;
  }

  const idResult = inventoryIdSchema.safeParse(formData.get("id"));
  if (!idResult.success) {
    return;
  }

  try {
    await deleteInventoryItem(session.restaurant.id, idResult.data);
    revalidatePath("/inventory");
  } catch {
    // The unchanged list is re-rendered; RLS also blocks the delete.
  }
}

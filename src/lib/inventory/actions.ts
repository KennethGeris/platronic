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
  inventoryFormValues,
  inventoryIdSchema,
  inventoryItemSchema,
  type InventoryFormValues,
} from "@/lib/inventory/schemas";

export type InventoryFormState = {
  error?: "invalidInput" | "forbidden" | "generic";
  success?: boolean;
  values?: InventoryFormValues;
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

export async function createInventoryItemAction(
  _previous: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  const values = inventoryFormValues(formData);
  const session = await requireInventoryEditor();
  if (!session) {
    return { error: "forbidden", values };
  }

  const parsed = inventoryItemSchema.safeParse(values);
  if (!parsed.success) {
    return { error: "invalidInput", values };
  }

  try {
    await insertInventoryItem(session.restaurant.id, parsed.data);
    revalidatePath("/inventory");
    return { success: true };
  } catch {
    return { error: "generic", values };
  }
}

export async function updateInventoryItemAction(
  _previous: InventoryFormState,
  formData: FormData,
): Promise<InventoryFormState> {
  const values = inventoryFormValues(formData);
  const session = await requireInventoryEditor();
  if (!session) {
    return { error: "forbidden", values };
  }

  const idResult = inventoryIdSchema.safeParse(formData.get("id"));
  const parsed = inventoryItemSchema.safeParse(values);
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput", values };
  }

  try {
    await updateInventoryItem(session.restaurant.id, idResult.data, parsed.data);
    revalidatePath("/inventory");
    return { success: true };
  } catch {
    return { error: "generic", values };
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

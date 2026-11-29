"use server";

import { revalidatePath } from "next/cache";
import { requireSession, type ActiveSession } from "@/lib/auth/dal";
import { canEditMenu } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import type { MenuItemRow } from "@/types/database";
import {
  categoryBelongsToTenant,
  insertCategory,
  insertMenuModifier,
  insertMenuItem,
  menuItemBelongsToTenant,
  menuModifierBelongsToTenant,
  moveMenuModifier,
  setCategoryActive,
  setMenuModifierActive,
  setMenuItemFields,
  updateCategory,
  updateMenuModifier,
  updateMenuItem,
} from "@/lib/menu/repository";
import {
  categorySchema,
  menuFormValues,
  menuIdSchema,
  menuItemSchema,
  menuModifierFormValues,
  modifierSchema,
  type MenuFormValues,
  type MenuModifierFormValues,
} from "@/lib/menu/schemas";

export type MenuFormState = {
  error?:
    | "invalidInput"
    | "forbidden"
    | "invalidCategory"
    | "invalidModifier"
    | "generic";
  success?: boolean;
  values?: MenuFormValues;
  modifierValues?: MenuModifierFormValues;
};

async function requireMenuEditor(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "menu") || !canEditMenu(session.role)) {
    return null;
  }
  return session;
}

export async function createCategoryAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const values = menuFormValues(formData);
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden", values };
  }

  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) {
    return { error: "invalidInput", values };
  }

  try {
    await insertCategory(session.restaurant.id, parsed.data);
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic", values };
  }
}

export async function updateCategoryAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const values = menuFormValues(formData);
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden", values };
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const parsed = categorySchema.safeParse(values);
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput", values };
  }

  try {
    await updateCategory(session.restaurant.id, idResult.data, parsed.data);
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic", values };
  }
}

export async function toggleCategoryAction(formData: FormData): Promise<void> {
  const session = await requireMenuEditor();
  if (!session) {
    return;
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  if (!idResult.success) {
    return;
  }

  try {
    await setCategoryActive(
      session.restaurant.id,
      idResult.data,
      formData.get("isActive") === "true",
    );
    revalidatePath("/menu");
  } catch {
    // The page reload shows the unchanged state; RLS also blocks the write.
  }
}

export async function createMenuItemAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const values = menuFormValues(formData);
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden", values };
  }

  const parsed = menuItemSchema.safeParse({
    ...values,
    priceCents: values.price,
    taxRateBps: values.taxRatePercent,
  });
  if (!parsed.success) {
    return { error: "invalidInput", values };
  }
  if (
    !(await categoryBelongsToTenant(
      session.restaurant.id,
      parsed.data.categoryId,
    ))
  ) {
    return { error: "invalidCategory", values };
  }

  try {
    await insertMenuItem(session.restaurant.id, parsed.data);
    revalidatePath("/menu");
    revalidatePath("/quick-start");
    return { success: true };
  } catch {
    return { error: "generic", values };
  }
}

export async function updateMenuItemAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const values = menuFormValues(formData);
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden", values };
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const parsed = menuItemSchema.safeParse({
    ...values,
    priceCents: values.price,
    taxRateBps: values.taxRatePercent,
  });
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput", values };
  }
  if (
    !(await categoryBelongsToTenant(
      session.restaurant.id,
      parsed.data.categoryId,
    ))
  ) {
    return { error: "invalidCategory", values };
  }

  try {
    await updateMenuItem(session.restaurant.id, idResult.data, parsed.data);
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic", values };
  }
}

export async function toggleMenuItemAction(formData: FormData): Promise<void> {
  const session = await requireMenuEditor();
  if (!session) {
    return;
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  if (!idResult.success) {
    return;
  }

  const field = formData.get("field") === "is_active" ? "is_active" : "is_available";
  const value = formData.get("value") === "true";
  const fields: Partial<Pick<MenuItemRow, "is_active" | "is_available">> =
    field === "is_active" ? { is_active: value } : { is_available: value };

  try {
    await setMenuItemFields(session.restaurant.id, idResult.data, fields);
    revalidatePath("/menu");
  } catch {
    // See toggleCategoryAction.
  }
}

export async function createMenuModifierAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const modifierValues = menuModifierFormValues(formData);
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden", modifierValues };
  }

  const itemResult = menuIdSchema.safeParse(formData.get("menuItemId"));
  const parsed = modifierSchema.safeParse({
    ...modifierValues,
    priceDeltaCents: modifierValues.priceDelta,
    removeDeltaCents: modifierValues.removeDelta,
  });
  if (!itemResult.success || !parsed.success) {
    return { error: "invalidInput", modifierValues };
  }
  if (
    !(await menuItemBelongsToTenant(session.restaurant.id, itemResult.data))
  ) {
    return { error: "invalidModifier", modifierValues };
  }

  try {
    await insertMenuModifier(
      session.restaurant.id,
      itemResult.data,
      parsed.data,
    );
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic", modifierValues };
  }
}

export async function updateMenuModifierAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const modifierValues = menuModifierFormValues(formData);
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden", modifierValues };
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const itemResult = menuIdSchema.safeParse(formData.get("menuItemId"));
  const parsed = modifierSchema.safeParse({
    ...modifierValues,
    priceDeltaCents: modifierValues.priceDelta,
    removeDeltaCents: modifierValues.removeDelta,
  });
  if (!idResult.success || !itemResult.success || !parsed.success) {
    return { error: "invalidInput", modifierValues };
  }
  if (
    !(await menuModifierBelongsToTenant(
      session.restaurant.id,
      idResult.data,
      itemResult.data,
    ))
  ) {
    return { error: "invalidModifier", modifierValues };
  }

  try {
    await updateMenuModifier(
      session.restaurant.id,
      idResult.data,
      parsed.data,
    );
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic", modifierValues };
  }
}

export async function toggleMenuModifierAction(formData: FormData): Promise<void> {
  const session = await requireMenuEditor();
  if (!session) {
    return;
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const itemResult = menuIdSchema.safeParse(formData.get("menuItemId"));
  if (!idResult.success || !itemResult.success) {
    return;
  }
  if (
    !(await menuModifierBelongsToTenant(
      session.restaurant.id,
      idResult.data,
      itemResult.data,
    ))
  ) {
    return;
  }

  try {
    await setMenuModifierActive(
      session.restaurant.id,
      idResult.data,
      formData.get("isActive") === "true",
    );
    revalidatePath("/menu");
  } catch {
    // The page reload shows the unchanged state; RLS also blocks the write.
  }
}

export async function moveMenuModifierAction(formData: FormData): Promise<void> {
  const session = await requireMenuEditor();
  if (!session) {
    return;
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const itemResult = menuIdSchema.safeParse(formData.get("menuItemId"));
  const direction = formData.get("direction");
  if (
    !idResult.success ||
    !itemResult.success ||
    (direction !== "up" && direction !== "down")
  ) {
    return;
  }
  if (
    !(await menuModifierBelongsToTenant(
      session.restaurant.id,
      idResult.data,
      itemResult.data,
    ))
  ) {
    return;
  }

  try {
    await moveMenuModifier(
      session.restaurant.id,
      idResult.data,
      itemResult.data,
      direction,
    );
    revalidatePath("/menu");
  } catch {
    // Reordering is best-effort; the unchanged order remains visible.
  }
}

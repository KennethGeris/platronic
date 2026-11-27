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
  menuIdSchema,
  menuItemSchema,
  modifierSchema,
} from "@/lib/menu/schemas";

export type MenuFormState = {
  error?:
    | "invalidInput"
    | "forbidden"
    | "invalidCategory"
    | "invalidModifier"
    | "generic";
  success?: boolean;
};

async function requireMenuEditor(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (!canAccessModule(session.role, "menu") || !canEditMenu(session.role)) {
    return null;
  }
  return session;
}

function formValues(formData: FormData) {
  return {
    nameEn: formData.get("nameEn"),
    nameFr: formData.get("nameFr") ?? "",
    sortOrder: formData.get("sortOrder") ?? 0,
    categoryId: formData.get("categoryId") ?? "",
    descriptionEn: formData.get("descriptionEn") ?? "",
    descriptionFr: formData.get("descriptionFr") ?? "",
    price: formData.get("price") ?? "",
    taxRateBps: formData.get("taxRatePercent") ?? "",
    isAvailable: formData.get("isAvailable") === "on",
  };
}

export async function createCategoryAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = categorySchema.safeParse(formValues(formData));
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await insertCategory(session.restaurant.id, parsed.data);
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function updateCategoryAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const parsed = categorySchema.safeParse(formValues(formData));
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await updateCategory(session.restaurant.id, idResult.data, parsed.data);
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic" };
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
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const values = formValues(formData);
  const parsed = menuItemSchema.safeParse({
    ...values,
    priceCents: values.price,
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }
  if (
    !(await categoryBelongsToTenant(
      session.restaurant.id,
      parsed.data.categoryId,
    ))
  ) {
    return { error: "invalidCategory" };
  }

  try {
    await insertMenuItem(session.restaurant.id, parsed.data);
    revalidatePath("/menu");
    revalidatePath("/quick-start");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function updateMenuItemAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const values = formValues(formData);
  const parsed = menuItemSchema.safeParse({
    ...values,
    priceCents: values.price,
  });
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }
  if (
    !(await categoryBelongsToTenant(
      session.restaurant.id,
      parsed.data.categoryId,
    ))
  ) {
    return { error: "invalidCategory" };
  }

  try {
    await updateMenuItem(session.restaurant.id, idResult.data, parsed.data);
    revalidatePath("/menu");
    return { success: true };
  } catch {
    return { error: "generic" };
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

function modifierValues(formData: FormData) {
  return {
    nameEn: formData.get("nameEn"),
    nameFr: formData.get("nameFr") ?? "",
    priceDeltaCents: formData.get("priceDelta") ?? "0",
    removeDeltaCents: formData.get("removeDelta") ?? "0",
    isDefault: formData.get("isDefault") === "on",
  };
}

export async function createMenuModifierAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const itemResult = menuIdSchema.safeParse(formData.get("menuItemId"));
  const parsed = modifierSchema.safeParse(modifierValues(formData));
  if (!itemResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }
  if (
    !(await menuItemBelongsToTenant(session.restaurant.id, itemResult.data))
  ) {
    return { error: "invalidModifier" };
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
    return { error: "generic" };
  }
}

export async function updateMenuModifierAction(
  _previous: MenuFormState,
  formData: FormData,
): Promise<MenuFormState> {
  const session = await requireMenuEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = menuIdSchema.safeParse(formData.get("id"));
  const itemResult = menuIdSchema.safeParse(formData.get("menuItemId"));
  const parsed = modifierSchema.safeParse(modifierValues(formData));
  if (!idResult.success || !itemResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }
  if (
    !(await menuModifierBelongsToTenant(
      session.restaurant.id,
      idResult.data,
      itemResult.data,
    ))
  ) {
    return { error: "invalidModifier" };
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
    return { error: "generic" };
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

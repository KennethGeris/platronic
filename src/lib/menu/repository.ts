import "server-only";

import {
  loadMenuIngredientLinks,
  type MenuIngredientLinks,
} from "@/lib/inventory/menu-availability";
import { createClient } from "@/lib/supabase/server";
import type {
  MenuCategoryRow,
  MenuItemRow,
  MenuModifierRow,
} from "@/types/database";
import type {
  CategoryInput,
  IngredientLinkInput,
  MenuItemInput,
  MenuModifierInput,
} from "./schemas";

export type MenuData = {
  categories: MenuCategoryRow[];
  items: MenuItemRow[];
};

/**
 * All menu reads/writes take an explicit tenant id. The id comes from the
 * server-side active session, never from a client form. RLS is the backstop.
 */
export async function listMenu(tenantId: string): Promise<MenuData> {
  const supabase = await createClient();

  const [categories, items] = await Promise.all([
    supabase
      .from("menu_categories")
      .select("*")
      .eq("restaurant_id", tenantId)
      .order("sort_order", { ascending: true })
      .order("name_en", { ascending: true }),
    supabase
      .from("menu_items")
      .select("*")
      .eq("restaurant_id", tenantId)
      .order("sort_order", { ascending: true })
      .order("name_en", { ascending: true }),
  ]);

  if (categories.error) {
    throw new Error(categories.error.message);
  }
  if (items.error) {
    throw new Error(items.error.message);
  }

  return { categories: categories.data ?? [], items: items.data ?? [] };
}

export async function categoryBelongsToTenant(
  tenantId: string,
  categoryId: string | null,
): Promise<boolean> {
  if (!categoryId) {
    return true;
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_categories")
    .select("id")
    .eq("id", categoryId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  return !error && Boolean(data);
}

export async function insertCategory(
  tenantId: string,
  input: CategoryInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("menu_categories").insert({
    restaurant_id: tenantId,
    name_en: input.nameEn,
    name_fr: input.nameFr,
    sort_order: input.sortOrder,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateCategory(
  tenantId: string,
  id: string,
  input: CategoryInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("menu_categories")
    .update({
      name_en: input.nameEn,
      name_fr: input.nameFr,
      sort_order: input.sortOrder,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function setCategoryActive(
  tenantId: string,
  id: string,
  isActive: boolean,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("menu_categories")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function insertMenuItem(
  tenantId: string,
  input: MenuItemInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("menu_items").insert({
    restaurant_id: tenantId,
    category_id: input.categoryId,
    name_en: input.nameEn,
    name_fr: input.nameFr,
    description_en: input.descriptionEn || null,
    description_fr: input.descriptionFr || null,
    price_cents: input.priceCents,
    tax_rate_bps: input.taxRateBps,
    is_available: input.isAvailable,
    sort_order: input.sortOrder,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateMenuItem(
  tenantId: string,
  id: string,
  input: MenuItemInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("menu_items")
    .update({
      category_id: input.categoryId,
      name_en: input.nameEn,
      name_fr: input.nameFr,
      description_en: input.descriptionEn || null,
      description_fr: input.descriptionFr || null,
      price_cents: input.priceCents,
      tax_rate_bps: input.taxRateBps,
      is_available: input.isAvailable,
      sort_order: input.sortOrder,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function setMenuItemFields(
  tenantId: string,
  id: string,
  fields: Partial<Pick<MenuItemRow, "is_active" | "is_available">>,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("menu_items")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

/** All reads below take an explicit tenant id; RLS remains the backstop. */
export async function listMenuModifiers(
  tenantId: string,
  menuItemIds?: readonly string[],
): Promise<MenuModifierRow[]> {
  const supabase = await createClient();
  let query = supabase
    .from("menu_modifiers")
    .select("*")
    .eq("restaurant_id", tenantId);
  if (menuItemIds) {
    query = query.in("menu_item_id", [...menuItemIds]);
  }

  const { data, error } = await query
    .order("menu_item_id", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

export async function listActiveMenuModifiers(
  tenantId: string,
): Promise<MenuModifierRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_modifiers")
    .select("*")
    .eq("restaurant_id", tenantId)
    .eq("is_active", true)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

export async function menuItemBelongsToTenant(
  tenantId: string,
  menuItemId: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_items")
    .select("id")
    .eq("id", menuItemId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();
  return !error && Boolean(data);
}

export async function menuModifierBelongsToTenant(
  tenantId: string,
  id: string,
  menuItemId?: string,
): Promise<boolean> {
  const supabase = await createClient();
  let query = supabase
    .from("menu_modifiers")
    .select("id")
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (menuItemId) {
    query = query.eq("menu_item_id", menuItemId);
  }
  const { data, error } = await query.maybeSingle();
  return !error && Boolean(data);
}

export async function insertMenuModifier(
  tenantId: string,
  menuItemId: string,
  input: MenuModifierInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("menu_modifiers").insert({
    restaurant_id: tenantId,
    menu_item_id: menuItemId,
    name_en: input.nameEn,
    name_fr: input.nameFr,
    price_delta_cents: input.priceDeltaCents,
    is_default: input.isDefault,
    remove_delta_cents: input.removeDeltaCents,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateMenuModifier(
  tenantId: string,
  id: string,
  input: MenuModifierInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("menu_modifiers")
    .update({
      name_en: input.nameEn,
      name_fr: input.nameFr,
      price_delta_cents: input.priceDeltaCents,
      is_default: input.isDefault,
      remove_delta_cents: input.removeDeltaCents,
    })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function setMenuModifierActive(
  tenantId: string,
  id: string,
  isActive: boolean,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("menu_modifiers")
    .update({ is_active: isActive })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * menu_modifiers has no sort_order column, so display order is the stable order
 * of created_at (with id as tie-breaker). Moving a modifier swaps its timestamp
 * with its neighbour; rows are always scoped to the tenant and menu item.
 */
export async function moveMenuModifier(
  tenantId: string,
  id: string,
  menuItemId: string,
  direction: "up" | "down",
): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("menu_modifiers")
    .select("id,created_at")
    .eq("restaurant_id", tenantId)
    .eq("menu_item_id", menuItemId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    throw new Error(error.message);
  }

  const rows = data ?? [];
  const index = rows.findIndex((row) => row.id === id);
  const neighbourIndex = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || neighbourIndex < 0 || neighbourIndex >= rows.length) {
    return;
  }

  const current = rows[index];
  const neighbour = rows[neighbourIndex];
  const neighbourTime = Date.parse(neighbour.created_at);
  if (Number.isNaN(neighbourTime)) {
    return;
  }
  const currentCreatedAt = new Date(
    direction === "up" ? neighbourTime - 1 : neighbourTime + 1,
  ).toISOString();

  const first = await supabase
    .from("menu_modifiers")
    // created_at is the stable display order for modifiers; the generated
    // update type omits it, but the column exists in migration 0001.
    .update({ created_at: currentCreatedAt } as never)
    .eq("id", current.id)
    .eq("restaurant_id", tenantId)
    .eq("menu_item_id", menuItemId);
  if (first.error) {
    throw new Error(first.error.message);
  }

  const second = await supabase
    .from("menu_modifiers")
    .update({ created_at: current.created_at } as never)
    .eq("id", neighbour.id)
    .eq("restaurant_id", tenantId)
    .eq("menu_item_id", menuItemId);
  if (second.error) {
    throw new Error(second.error.message);
  }
}

/** Migration 0026 links are not in the generated Database type yet. */
type IngredientLinkResult = { error: { message: string } | null };
type IngredientLinkQuery = {
  insert(row: Record<string, unknown>): PromiseLike<IngredientLinkResult>;
  delete(): IngredientLinkQuery;
  eq(column: string, value: string): IngredientLinkQuery;
};
type IngredientLinkAdmin = {
  from(
    table: "menu_item_ingredients" | "menu_modifier_ingredients",
  ): IngredientLinkQuery;
};

export async function listMenuIngredientLinks(
  tenantId: string,
): Promise<MenuIngredientLinks> {
  const supabase = await createClient();
  return loadMenuIngredientLinks(supabase, tenantId);
}

async function insertIngredientLink(
  tenantId: string,
  table: "menu_item_ingredients" | "menu_modifier_ingredients",
  parentColumn: "menu_item_id" | "menu_modifier_id",
  input: IngredientLinkInput,
): Promise<void> {
  const supabase = await createClient();
  const admin = supabase as unknown as IngredientLinkAdmin;
  const { error } = await admin.from(table).insert({
    restaurant_id: tenantId,
    [parentColumn]: input.parentId,
    inventory_item_id: input.inventoryItemId,
    quantity_required: input.quantityRequired,
    ...(table === "menu_item_ingredients" ? { is_core: input.isCore } : {}),
  });
  if (error) {
    throw new Error(error.message);
  }
}

async function deleteIngredientLink(
  tenantId: string,
  table: "menu_item_ingredients" | "menu_modifier_ingredients",
  id: string,
): Promise<void> {
  const supabase = await createClient();
  const admin = supabase as unknown as IngredientLinkAdmin;
  const result = await (admin
    .from(table)
    .delete()
    .eq("id", id)
    .eq("restaurant_id", tenantId) as unknown as PromiseLike<IngredientLinkResult>);
  if (result.error) {
    throw new Error(result.error.message);
  }
}

export function insertMenuItemIngredient(
  tenantId: string,
  input: IngredientLinkInput,
): Promise<void> {
  return insertIngredientLink(
    tenantId,
    "menu_item_ingredients",
    "menu_item_id",
    input,
  );
}

export function insertMenuModifierIngredient(
  tenantId: string,
  input: IngredientLinkInput,
): Promise<void> {
  return insertIngredientLink(
    tenantId,
    "menu_modifier_ingredients",
    "menu_modifier_id",
    input,
  );
}

export function deleteMenuItemIngredient(
  tenantId: string,
  id: string,
): Promise<void> {
  return deleteIngredientLink(tenantId, "menu_item_ingredients", id);
}

export function deleteMenuModifierIngredient(
  tenantId: string,
  id: string,
): Promise<void> {
  return deleteIngredientLink(tenantId, "menu_modifier_ingredients", id);
}

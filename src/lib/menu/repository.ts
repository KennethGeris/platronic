import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { MenuCategoryRow, MenuItemRow } from "@/types/database";
import type { CategoryInput, MenuItemInput } from "./schemas";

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

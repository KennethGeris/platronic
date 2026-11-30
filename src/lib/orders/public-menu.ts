import "server-only";

import { localizedText } from "@/lib/i18n/localized";
import { loadMenuStockAvailability } from "@/lib/inventory/menu-availability";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PublicMenuCategory, PublicMenuItem } from "./types";

export type PublicMenuSnapshot = {
  restaurant: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    timezone: string;
    defaultTaxRateBps: number;
  };
  diningTable: { id: string; label: string } | null;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
};

/**
 * Shared server-side loader for the takeout and table QR pages. Public reads
 * use the service role so the browser never needs anon SELECT on base tables;
 * published status and, for QR links, a live table token are still checked.
 */
export async function loadPublicMenu(
  slug: string,
  tableToken?: string,
): Promise<PublicMenuSnapshot | null> {
  const supabase = createAdminClient();

  const { data: restaurant, error: restaurantError } = await supabase
    .from("restaurants")
    .select("id,name,address,phone,timezone,default_tax_rate_bps")
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

  // Supabase reports failures as `{ data: null, error }`. Only a successful
  // lookup with no row means "no such published restaurant"; a query error is
  // an outage and must not be rendered as a 404 to guests.
  if (restaurantError) {
    throw new Error(restaurantError.message);
  }
  if (!restaurant) {
    return null;
  }

  const tableResult = tableToken
    ? await supabase
        .from("dining_tables")
        .select("id,label")
        .eq("restaurant_id", restaurant.id)
        .eq("qr_token", tableToken)
        .neq("status", "inactive")
        .maybeSingle()
    : { data: null, error: null };

  if (tableResult.error) {
    throw new Error(tableResult.error.message);
  }
  if (tableToken && !tableResult.data) {
    return null;
  }

  const [categoriesResult, itemsResult, availability] = await Promise.all([
    supabase
      .from("menu_categories")
      .select("id,name_en,name_fr")
      .eq("restaurant_id", restaurant.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("menu_items")
      .select(
        "id,category_id,name_en,name_fr,description_en,description_fr,price_cents,tax_rate_bps,is_available",
      )
      .eq("restaurant_id", restaurant.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    loadMenuStockAvailability(supabase, restaurant.id),
  ]);

  const menuErrors = [categoriesResult.error, itemsResult.error].filter(
    (error): error is NonNullable<typeof error> => Boolean(error),
  );
  if (menuErrors.length > 0) {
    throw new Error(menuErrors.map((error) => error.message).join("; "));
  }

  const categories: PublicMenuCategory[] = (categoriesResult.data ?? []).map(
    (category) => ({
      id: category.id,
      nameEn: category.name_en,
      nameFr: localizedText(category.name_en, category.name_fr, true),
    }),
  );
  const items: PublicMenuItem[] = (itemsResult.data ?? []).map((item) => ({
    id: item.id,
    categoryId: item.category_id,
    nameEn: item.name_en,
    nameFr: localizedText(item.name_en, item.name_fr, true),
    descriptionEn: item.description_en,
    descriptionFr: localizedText(item.description_en, item.description_fr, true),
    priceCents: item.price_cents,
    taxRateBps: item.tax_rate_bps,
    // Core ingredient stock is authoritative even when staff left the manual
    // availability flag on. Guests only ever see the resulting boolean.
    isAvailable:
      item.is_available && !availability.unavailableItemIds.has(item.id),
  }));

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      address: restaurant.address,
      phone: restaurant.phone,
      timezone: restaurant.timezone,
      defaultTaxRateBps: restaurant.default_tax_rate_bps,
    },
    diningTable: tableResult.data,
    categories,
    items,
  };
}

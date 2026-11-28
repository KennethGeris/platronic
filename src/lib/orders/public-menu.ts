import "server-only";

import { localizedText } from "@/lib/i18n/localized";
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

  const { data: restaurant } = await supabase
    .from("restaurants")
    .select("id,name,address,phone,timezone,default_tax_rate_bps")
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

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

  if (tableToken && !tableResult.data) {
    return null;
  }

  const [categoriesResult, itemsResult] = await Promise.all([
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
  ]);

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
    isAvailable: item.is_available,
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

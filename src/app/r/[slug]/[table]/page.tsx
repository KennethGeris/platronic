import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { GuestTabs } from "@/components/bookings/guest-tabs";
import { GuestInfo } from "@/components/guest/guest-info";
import { Brand } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PublicMenu } from "@/components/qr/public-menu";
import { todayInTimeZone } from "@/lib/bookings/dates";
import { localizedText } from "@/lib/i18n/localized";
import { loadPublicSchedule } from "@/lib/hours/public-schedule";
import {
  defaultWeeklyHours,
  getDaySchedule,
} from "@/lib/hours/schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  PublicMenuCategory,
  PublicMenuItem,
} from "@/lib/orders/types";

type PageParams = {
  params: Promise<{ slug: string; table: string }>;
};

async function loadMenu(slug: string, tableToken: string) {
  // Public reads use the service role so the browser never needs anon SELECT
  // on base tables (which would expose every QR token and contact detail).
  // Published status, slug, and table token are still checked below.
  const supabase = createAdminClient();

  const { data: restaurant } = await supabase
    .from("restaurants")
    .select("id,name,address,phone,timezone")
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();

  if (!restaurant) {
    return null;
  }

  const [tableResult, categoriesResult, itemsResult] = await Promise.all([
    supabase
      .from("dining_tables")
      .select("id,label")
      .eq("restaurant_id", restaurant.id)
      .eq("qr_token", tableToken)
      .neq("status", "inactive")
      .maybeSingle(),
    supabase
      .from("menu_categories")
      .select("id,name_en,name_fr")
      .eq("restaurant_id", restaurant.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("menu_items")
      .select(
        "id,category_id,name_en,name_fr,description_en,description_fr,price_cents,is_available",
      )
      .eq("restaurant_id", restaurant.id)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  const diningTable = tableResult.data;
  if (!diningTable) {
    return null;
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
    isAvailable: item.is_available,
  }));

  return { restaurant, diningTable, categories, items };
}

export async function generateMetadata({ params }: PageParams) {
  const { slug } = await params;
  return {
    title: `Menu · ${slug}`,
  };
}

export default async function PublicMenuPage({ params }: PageParams) {
  const { slug, table } = await params;
  const common = await getTranslations("common");
  const locale = await getLocale();

  const data = await loadMenu(slug, table).catch(() => null);
  if (!data) {
    notFound();
  }

  const { restaurant, diningTable, categories, items } = data;
  const encodedSlug = encodeURIComponent(slug);
  const encodedTable = encodeURIComponent(table);
  const today = todayInTimeZone(restaurant.timezone);
  const schedule = await loadPublicSchedule(restaurant.id, today)
    .then((result) => result.today)
    .catch(() => getDaySchedule(defaultWeeklyHours(), [], today));

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border/70 bg-card/60">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-4 py-3">
          <Brand compact />
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl space-y-5 px-4 pb-16 pt-8">
        <GuestTabs
          active="order"
          orderHref={`/r/${encodedSlug}/${encodedTable}`}
          bookHref={`/r/${encodedSlug}/book?table=${encodedTable}`}
        />
        <GuestInfo
          address={restaurant.address}
          phone={restaurant.phone}
          locale={locale}
          schedule={schedule}
        />
        <PublicMenu
          slug={slug}
          tableToken={table}
          restaurantName={restaurant.name}
          tableLabel={diningTable.label}
          categories={categories}
          items={items}
        />
      </main>

      <footer className="border-t border-border/70 bg-card/40">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-5">
          <Link
            href="/"
            className="text-xs font-semibold text-primary hover:underline"
          >
            {common("open")} {common("appName")}
          </Link>
          <LocaleSwitcher />
        </div>
      </footer>
    </div>
  );
}

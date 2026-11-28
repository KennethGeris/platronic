import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArrowRight, CalendarDays, ShoppingBag } from "lucide-react";
import { GuestInfo } from "@/components/guest/guest-info";
import { Brand } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { buttonClasses } from "@/components/ui/button";
import { todayInTimeZone } from "@/lib/bookings/dates";
import { loadPublicSchedule } from "@/lib/hours/public-schedule";
import { defaultWeeklyHours, getDaySchedule } from "@/lib/hours/schedule";
import { createAdminClient } from "@/lib/supabase/admin";

type PageProps = {
  params: Promise<{ slug: string }>;
};

async function loadRestaurant(slug: string) {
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

  // Prefer a seated table so the linked QR menu can submit an order. A table
  // that is merely active would pass the public token check but fail the
  // server-side occupied-table guard on the first order attempt.
  const { data: occupiedTable } = await supabase
    .from("dining_tables")
    .select("qr_token")
    .eq("restaurant_id", restaurant.id)
    .eq("status", "occupied")
    .order("label", { ascending: true })
    .limit(1)
    .maybeSingle();

  let orderTable = occupiedTable;
  if (!orderTable) {
    const { data: activeTable } = await supabase
      .from("dining_tables")
      .select("qr_token")
      .eq("restaurant_id", restaurant.id)
      .neq("status", "inactive")
      .order("label", { ascending: true })
      .limit(1)
      .maybeSingle();
    orderTable = activeTable;
  }

  return { restaurant, orderTable };
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  return {
    title: `${slug} · Platoric`,
  };
}

export default async function RestaurantPage({ params }: PageProps) {
  const { slug } = await params;
  const common = await getTranslations("common");
  const t = await getTranslations("guestHome");
  const locale = await getLocale();

  const data = await loadRestaurant(slug).catch(() => null);
  if (!data) {
    notFound();
  }
  const { restaurant, orderTable } = data;

  const today = todayInTimeZone(restaurant.timezone);
  const schedule = await loadPublicSchedule(restaurant.id, today)
    .then((result) => result.today)
    .catch(() => getDaySchedule(defaultWeeklyHours(), [], today));

  const encodedSlug = encodeURIComponent(slug);
  const bookHref = `/r/${encodedSlug}/book`;
  const orderHref = orderTable
    ? `/r/${encodedSlug}/${encodeURIComponent(orderTable.qr_token)}`
    : null;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border/70 bg-card/60">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Brand compact />
          <span className="text-xs font-semibold text-muted-foreground">
            {t("poweredBy")}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-8 px-4 pb-16 pt-10">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-primary">
            {t("eyebrow")}
          </p>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {restaurant.name}
          </h1>
          <p className="max-w-xl text-sm text-muted-foreground">
            {t("subtitle")}
          </p>
          <GuestInfo
            address={restaurant.address}
            phone={restaurant.phone}
            locale={locale}
            schedule={schedule}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader className="space-y-3">
              <span className="grid size-10 place-items-center rounded-full bg-accent text-accent-foreground">
                <ShoppingBag className="size-5" aria-hidden="true" />
              </span>
              <CardTitle>{t("orderTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">{t("orderBody")}</p>
              {orderHref ? (
                <Link
                  href={orderHref}
                  className={buttonClasses({ variant: "outline", size: "sm" })}
                >
                  {t("orderAction")}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("orderUnavailable")}
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="border-primary/40">
            <CardHeader className="space-y-3">
              <span className="grid size-10 place-items-center rounded-full bg-primary text-primary-foreground">
                <CalendarDays className="size-5" aria-hidden="true" />
              </span>
              <CardTitle>{t("bookTitle")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">{t("bookBody")}</p>
              <Link href={bookHref} className={buttonClasses({ size: "sm" })}>
                {t("bookAction")}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </CardContent>
          </Card>
        </div>
      </main>

      <footer className="border-t border-border/70 bg-card/40">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-5">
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

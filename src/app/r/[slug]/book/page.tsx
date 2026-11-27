import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { GuestBooking } from "@/components/bookings/guest-booking";
import { GuestTabs } from "@/components/bookings/guest-tabs";
import { GuestInfo } from "@/components/guest/guest-info";
import { Brand } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { todayInTimeZone } from "@/lib/bookings/dates";
import { loadPublicSchedule } from "@/lib/hours/public-schedule";
import {
  defaultWeeklyHours,
  getDaySchedule,
  type ClosureInput,
} from "@/lib/hours/schedule";
import { qrTokenSchema } from "@/lib/tables/schemas";
import { createAdminClient } from "@/lib/supabase/admin";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ table?: string | string[] | undefined }>;
};

async function loadBookingPage(slug: string, tableToken: string | null) {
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

  let orderHref: string | null = null;
  if (tableToken && qrTokenSchema.safeParse(tableToken).success) {
    const { data: table } = await supabase
      .from("dining_tables")
      .select("id")
      .eq("restaurant_id", restaurant.id)
      .eq("qr_token", tableToken)
      .neq("status", "inactive")
      .maybeSingle();

    if (table) {
      orderHref = `/r/${encodeURIComponent(slug)}/${encodeURIComponent(tableToken)}`;
    }
  }

  return { restaurant, orderHref };
}

export async function generateMetadata({ params }: Pick<PageProps, "params">) {
  const { slug } = await params;
  return {
    title: `Book a table · ${slug}`,
  };
}

export default async function BookTablePage({
  params,
  searchParams,
}: PageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const rawToken = query.table;
  const tableToken = Array.isArray(rawToken) ? rawToken[0] : rawToken;
  const common = await getTranslations("common");
  const guestNav = await getTranslations("guestNav");
  const locale = await getLocale();

  const data = await loadBookingPage(slug, tableToken ?? null).catch(() => null);
  if (!data) {
    notFound();
  }

  const { restaurant, orderHref } = data;
  const today = todayInTimeZone(restaurant.timezone);
  const fallbackHours = defaultWeeklyHours();
  const schedule = await loadPublicSchedule(restaurant.id, today)
    .catch(() => ({
      weeklyHours: fallbackHours,
      closures: [] as ClosureInput[],
      today: getDaySchedule(fallbackHours, [], today),
    }));
  const bookHref = tableToken
    ? `/r/${encodeURIComponent(slug)}/book?table=${encodeURIComponent(tableToken)}`
    : `/r/${encodeURIComponent(slug)}/book`;

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b border-border/70 bg-card/60">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Brand compact />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <CalendarDays className="size-3.5" aria-hidden="true" />
            {guestNav("book")}
          </span>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-5 px-4 pb-16 pt-8">
        <GuestTabs
          active="book"
          orderHref={orderHref}
          bookHref={bookHref}
        />
        <GuestInfo
          address={restaurant.address}
          phone={restaurant.phone}
          locale={locale}
          schedule={schedule.today}
        />
        <GuestBooking
          slug={slug}
          restaurantName={restaurant.name}
          today={today}
          locale={locale}
          orderHref={orderHref}
          weeklyHours={schedule.weeklyHours}
          closures={schedule.closures}
        />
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

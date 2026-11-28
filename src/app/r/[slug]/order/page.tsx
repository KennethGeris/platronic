import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { GuestInfo } from "@/components/guest/guest-info";
import { Brand } from "@/components/brand";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { PublicMenu } from "@/components/qr/public-menu";
import { todayInTimeZone } from "@/lib/bookings/dates";
import { defaultWeeklyHours, getDaySchedule } from "@/lib/hours/schedule";
import { loadPublicSchedule } from "@/lib/hours/public-schedule";
import { loadPublicMenu } from "@/lib/orders/public-menu";

type PageParams = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageParams) {
  const { slug } = await params;
  return {
    title: `Takeout order · ${slug}`,
  };
}

export default async function OnlineOrderPage({ params }: PageParams) {
  const { slug } = await params;
  const common = await getTranslations("common");
  const locale = await getLocale();

  const data = await loadPublicMenu(slug).catch(() => null);
  if (!data) {
    notFound();
  }

  const { restaurant, categories, items } = data;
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
        <GuestInfo
          address={restaurant.address}
          phone={restaurant.phone}
          locale={locale}
          schedule={schedule}
        />
        <PublicMenu
          mode="online"
          slug={slug}
          restaurantName={restaurant.name}
          defaultTaxRateBps={restaurant.defaultTaxRateBps}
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

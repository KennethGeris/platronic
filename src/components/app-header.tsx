import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ExternalLink, UserRound } from "lucide-react";
import { RestaurantSwitcher } from "@/components/restaurant-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import type { ActiveSession } from "@/lib/auth/dal";
import { uniqueRestaurantOptions } from "@/lib/auth/restaurant-options";
import { listTables } from "@/lib/tables/repository";

export async function AppHeader({ session }: { session: ActiveSession }) {
  const common = await getTranslations("common");
  const roles = await getTranslations("roles");
  const publicLinks = await getTranslations("publicLinks");
  const options = uniqueRestaurantOptions(
    session.memberships.flatMap((membership) =>
      membership.restaurants
        ? [
            {
              id: membership.restaurant_id,
              name: membership.restaurants.name,
              role: membership.role,
            },
          ]
        : [],
    ),
  );

  const tables = await listTables(session.restaurant.id).catch(() => []);
  const orderTable =
    tables.find((table) => table.status === "occupied") ??
    tables.find((table) => table.status !== "inactive");
  const slug = encodeURIComponent(session.restaurant.slug);
  const publicHref = `/r/${slug}`;
  const reservationHref = `${publicHref}/book`;
  const orderHref = orderTable
    ? `${publicHref}/${encodeURIComponent(orderTable.qr_token)}`
    : null;

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <RestaurantSwitcher
            items={
              options.length > 0
                ? options
                : [
                    {
                      id: session.restaurant.id,
                      name: session.restaurant.name,
                      role: session.role,
                    },
                  ]
            }
            activeId={session.restaurant.id}
          />
          <p className="px-2 text-xs text-muted-foreground">
            {roles(session.role)}
          </p>
        </div>
        <Link
          href="/profile"
          aria-label={common("profile")}
          title={common("profile")}
          className="inline-flex max-w-48 items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <UserRound className="size-4 shrink-0" aria-hidden="true" />
          <span className="hidden truncate md:inline">
            {session.user.email ?? common("profile")}
          </span>
        </Link>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <details className="relative">
          <summary
            aria-label={publicLinks("title")}
            title={publicLinks("title")}
            className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            <span className="hidden md:inline">{publicLinks("title")}</span>
          </summary>
          <div className="absolute right-0 z-50 mt-2 w-52 rounded-md border border-border bg-card p-1 shadow-lg">
            <Link
              href={publicHref}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded px-3 py-2 text-sm transition-colors hover:bg-muted"
            >
              {publicLinks("publicScreen")}
            </Link>
            <Link
              href={reservationHref}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded px-3 py-2 text-sm transition-colors hover:bg-muted"
            >
              {publicLinks("reservations")}
            </Link>
            {orderHref ? (
              <Link
                href={orderHref}
                target="_blank"
                rel="noopener noreferrer"
                className="block rounded px-3 py-2 text-sm transition-colors hover:bg-muted"
              >
                {publicLinks("onlineOrder")}
              </Link>
            ) : (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                {publicLinks("addTable")}
              </p>
            )}
          </div>
        </details>
        <SignOutButton />
      </div>
    </header>
  );
}

import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { RestaurantSwitcher } from "@/components/restaurant-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import { Badge } from "@/components/ui/badge";
import type { ActiveSession } from "@/lib/auth/dal";
import { uniqueRestaurantOptions } from "@/lib/auth/restaurant-options";

export async function AppHeader({ session }: { session: ActiveSession }) {
  const roles = await getTranslations("roles");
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
        <Badge variant="neutral" className="hidden max-w-48 truncate md:inline-flex">
          {session.user.email}
        </Badge>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <LocaleSwitcher />
        <SignOutButton />
      </div>
    </header>
  );
}

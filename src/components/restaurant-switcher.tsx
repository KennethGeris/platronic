"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { switchRestaurantAction } from "@/lib/auth/actions";
import type { MemberRole } from "@/types/database";

export type RestaurantOption = {
  id: string;
  name: string;
  role: MemberRole;
};

export function RestaurantSwitcher({
  items,
  activeId,
}: {
  items: RestaurantOption[];
  activeId: string;
}) {
  const t = useTranslations("switcher");
  const roles = useTranslations("roles");

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <form action={switchRestaurantAction} className="min-w-0">
        <select
          name="restaurantId"
          aria-label={t("label")}
          value={activeId}
          onChange={(event) => event.currentTarget.form?.requestSubmit()}
          className="max-w-44 rounded-md border border-border bg-card px-2 py-1 text-sm font-semibold text-foreground outline-none focus:ring-2 focus:ring-ring/40 sm:max-w-56"
        >
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {roles(item.role)}
            </option>
          ))}
        </select>
        <button type="submit" className="sr-only">
          {t("switch")}
        </button>
      </form>

      <Link
        href="/onboarding"
        aria-label={t("addRestaurant")}
        title={t("addRestaurant")}
        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <Plus className="size-4" aria-hidden="true" />
      </Link>
    </div>
  );
}

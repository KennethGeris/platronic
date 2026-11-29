"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Armchair,
  BarChart3,
  Boxes,
  CalendarClock,
  ChefHat,
  LayoutDashboard,
  LayoutGrid,
  MapPinned,
  MoreHorizontal,
  Receipt,
  Settings,
  UserCog,
  Users,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import { Brand } from "@/components/brand";
import {
  type ModuleDefinition,
  type ModuleGroup,
  type ModuleId,
} from "@/lib/modules/registry";
import { cn } from "@/lib/utils";

const moduleIcons: Record<ModuleId, LucideIcon> = {
  dashboard: LayoutDashboard,
  orders: Receipt,
  floorPlan: LayoutGrid,
  floor: MapPinned,
  kitchen: ChefHat,
  tables: Armchair,
  reservations: CalendarClock,
  menu: UtensilsCrossed,
  inventory: Boxes,
  customers: Users,
  staff: UserCog,
  reports: BarChart3,
  settings: Settings,
};

const groupKeys: ModuleGroup[] = [
  "groupOperations",
  "groupConfiguration",
  "groupCatalog",
  "groupBusiness",
];

const primaryIds: ModuleId[] = [
  "dashboard",
  "orders",
  "floor",
  "kitchen",
  "menu",
];

export function AppNav({
  restaurantName,
  modules,
}: {
  restaurantName: string;
  modules: ModuleDefinition[];
}) {
  const pathname = usePathname();
  const t = useTranslations("nav");
  // Tie the drawer to the path where it was opened so navigation closes it
  // without a state-setting effect.
  const [openMenuForPath, setOpenMenuForPath] = useState<string | null>(null);
  const menuOpen = openMenuForPath === pathname;
  const closeMenu = () => setOpenMenuForPath(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenuForPath(null);
      }
    };
    // History navigation can bring us back to the path where the drawer was
    // opened. Clear it so Back/Forward never reopens the menu on its own.
    const closeOnHistoryChange = () => setOpenMenuForPath(null);
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("popstate", closeOnHistoryChange);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("popstate", closeOnHistoryChange);
    };
  }, [menuOpen]);

  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);

  const groups = groupKeys
    .map((key) => ({
      key,
      items: modules.filter((module) => module.group === key),
    }))
    .filter((group) => group.items.length > 0);

  const primary = primaryIds
    .map((id) => modules.find((module) => module.id === id))
    .filter((module): module is ModuleDefinition => Boolean(module))
    .slice(0, 5);

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-card lg:flex">
        <div className="flex h-16 items-center border-b border-border px-5">
          <Brand />
        </div>

        <div className="border-b border-border px-5 py-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {restaurantName}
          </p>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
          {groups.map((group) => (
            <div key={group.key}>
              <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t(group.key)}
              </p>
              <ul className="space-y-0.5">
                {group.items.map((module) => {
                  const Icon = moduleIcons[module.id];
                  const active = isActive(module.href);
                  return (
                    <li key={module.id}>
                      <Link
                        href={module.href}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-primary-soft text-amber-950"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <Icon className="size-4" aria-hidden="true" />
                        {t(module.labelKey)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>

      {menuOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label={t("closeMenu")}
            className="absolute inset-0 h-full w-full bg-black/40"
            onClick={() => closeMenu()}
          />
          <div
            id="mobile-module-menu"
            role="dialog"
            aria-modal="true"
            aria-label={t("openMenu")}
            className="safe-bottom absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-border bg-card p-4 shadow-lg"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="truncate text-sm font-semibold">{restaurantName}</p>
              <button
                autoFocus
                type="button"
                aria-label={t("closeMenu")}
                onClick={() => closeMenu()}
                className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-5">
              {groups.map((group) => (
                <div key={group.key}>
                  <p className="pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t(group.key)}
                  </p>
                  <ul className="grid grid-cols-2 gap-1">
                    {group.items.map((module) => {
                      const Icon = moduleIcons[module.id];
                      const active = isActive(module.href);
                      return (
                        <li key={module.id}>
                          <Link
                            href={module.href}
                            aria-current={active ? "page" : undefined}
                            onClick={() => closeMenu()}
                            className={cn(
                              "flex items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                              active
                                ? "bg-primary-soft text-amber-950"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            <Icon className="size-4" aria-hidden="true" />
                            <span className="truncate">{t(module.labelKey)}</span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      <nav
        aria-label={t("openMenu")}
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur lg:hidden"
      >
        <ul className="grid grid-cols-6">
          {primary.map((module) => {
            const Icon = moduleIcons[module.id];
            const active = isActive(module.href);
            return (
              <li key={module.id}>
                <Link
                  href={module.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium",
                    active ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  <Icon
                    className={cn("size-5", active && "text-primary")}
                    aria-hidden="true"
                  />
                  <span className="max-w-full truncate">
                    {t(module.labelKey)}
                  </span>
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? "mobile-module-menu" : undefined}
              onClick={() =>
                setOpenMenuForPath((current) =>
                  current === pathname ? null : pathname,
                )
              }
              className="flex flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium text-muted-foreground"
            >
              <MoreHorizontal className="size-5" aria-hidden="true" />
              <span className="max-w-full truncate">{t("more")}</span>
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}

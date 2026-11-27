"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { CalendarDays, UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  active: "order" | "book";
  orderHref: string | null;
  bookHref: string;
};

export function GuestTabs({ active, orderHref, bookHref }: Props) {
  const t = useTranslations("guestNav");

  return (
    <nav
      aria-label={t("label")}
      className="flex flex-wrap gap-2 rounded-lg border border-border bg-card p-1.5"
    >
      {orderHref ? (
        <Link
          href={orderHref}
          aria-current={active === "order" ? "page" : undefined}
          className={cn(
            "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors",
            active === "order"
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <UtensilsCrossed className="size-4" aria-hidden="true" />
          {t("order")}
        </Link>
      ) : (
        <span className="inline-flex cursor-not-allowed items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-muted-foreground opacity-60">
          <UtensilsCrossed className="size-4" aria-hidden="true" />
          {t("order")}
        </span>
      )}
      <Link
        href={bookHref}
        aria-current={active === "book" ? "page" : undefined}
        className={cn(
          "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition-colors",
          active === "book"
            ? "bg-primary text-primary-foreground"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <CalendarDays className="size-4" aria-hidden="true" />
        {t("book")}
      </Link>
    </nav>
  );
}

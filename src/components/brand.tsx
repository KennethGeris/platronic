"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { UtensilsCrossed } from "lucide-react";
import { cn } from "@/lib/utils";

export function Brand({
  className,
  compact = false,
}: {
  className?: string;
  compact?: boolean;
}) {
  const t = useTranslations("common");

  return (
    <Link
      href="/"
      className={cn(
        "inline-flex items-center gap-2 font-semibold tracking-tight",
        className,
      )}
    >
      <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm">
        <UtensilsCrossed className="size-4" aria-hidden="true" />
      </span>
      {!compact && <span className="text-base">{t("appName")}</span>}
    </Link>
  );
}

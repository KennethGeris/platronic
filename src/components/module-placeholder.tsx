import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { LucideIcon } from "lucide-react";
import { requireSession } from "@/lib/auth/dal";
import { canAccessModule } from "@/lib/modules/access";
import type { ModuleId } from "@/lib/modules/registry";
import { ModuleLocked } from "@/components/module-locked";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export async function ModulePlaceholder({
  module,
  icon: Icon,
}: {
  module: ModuleId;
  icon: LucideIcon;
}) {
  const session = await requireSession();
  const t = await getTranslations(`modules.${module}`);
  const common = await getTranslations("common");
  const nav = await getTranslations("nav");

  if (!canAccessModule(session.role, module)) {
    return <ModuleLocked />;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-primary-soft text-amber-900">
          <Icon className="size-6" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("description")}
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col items-start gap-4 p-6">
          <Badge variant="primary">{t("phase")}</Badge>
          <p className="text-sm text-muted-foreground">
            {common("scaffolded")} · {common("plannedFor", { phase: t("phase") })}
          </p>
          <Link
            href="/dashboard"
            className={buttonClasses({ variant: "outline", size: "sm" })}
          >
            {nav("dashboard")}
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}

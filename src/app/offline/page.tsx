import { getTranslations } from "next-intl/server";
import { WifiOff } from "lucide-react";
import { ReloadButton } from "@/components/reload-button";

export default async function OfflinePage() {
  const t = await getTranslations("offline");

  return (
    <div className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-8 text-center shadow-sm">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-warning-soft text-warning">
          <WifiOff className="size-6" aria-hidden="true" />
        </span>
        <h1 className="text-xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {t("body")}
        </p>
        <ReloadButton label={t("retry")} />
      </div>
    </div>
  );
}

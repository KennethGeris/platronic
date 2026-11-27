import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export default async function ProfilePage() {
  const t = await getTranslations("profile");
  const session = await requireSession();

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, locale")
    .eq("id", session.user.id)
    .maybeSingle();

  const metadata = session.user.user_metadata as Record<string, unknown> | undefined;
  const metadataName =
    typeof metadata?.full_name === "string" ? metadata.full_name.trim() : "";
  const fullName = profile?.full_name?.trim() || metadataName || "—";

  return (
    <div className="max-w-2xl space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>{t("accountTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("nameLabel")}
            </p>
            <p className="text-sm font-medium">{fullName}</p>
          </div>
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("emailLabel")}
            </p>
            <p className="break-all text-sm font-medium">
              {session.user.email ?? "—"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("languageTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">{t("languageHint")}</p>
          <LocaleSwitcher />
        </CardContent>
      </Card>
    </div>
  );
}

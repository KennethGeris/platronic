import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LoginForm } from "@/components/auth/login-form";
import { Alert } from "@/components/ui/alert";
import { getCurrentUser } from "@/lib/auth/dal";
import { getSupabasePublicEnv } from "@/lib/env";

export default async function LoginPage() {
  const t = await getTranslations("auth");
  const common = await getTranslations("common");
  const { configured } = getSupabasePublicEnv();

  if (configured) {
    const user = await getCurrentUser();
    if (user) {
      redirect("/dashboard");
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t("loginTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("loginSubtitle")}</p>
      </div>

      {configured ? (
        <LoginForm />
      ) : (
        <Alert variant="warning">
          <p className="font-semibold">{common("setupRequired")}</p>
          <p className="mt-1">{common("setupHint")}</p>
        </Alert>
      )}
    </div>
  );
}

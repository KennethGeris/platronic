import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { SignUpForm } from "@/components/auth/signup-form";
import { Alert } from "@/components/ui/alert";
import { getCurrentUser } from "@/lib/auth/dal";
import { getSupabasePublicEnv } from "@/lib/env";

export default async function SignUpPage() {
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
        <h1 className="text-2xl font-bold tracking-tight">{t("signupTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("signupSubtitle")}</p>
      </div>

      {configured ? (
        <SignUpForm />
      ) : (
        <Alert variant="warning">
          <p className="font-semibold">{common("setupRequired")}</p>
          <p className="mt-1">{common("setupHint")}</p>
        </Alert>
      )}
    </div>
  );
}

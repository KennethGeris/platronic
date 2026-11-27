import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { OnboardingForm } from "@/components/auth/onboarding-form";
import { SetupPanel } from "@/components/setup-panel";
import { getCurrentUser, getMemberships } from "@/lib/auth/dal";
import { getSupabasePublicEnv } from "@/lib/env";

export default async function OnboardingPage() {
  const t = await getTranslations("onboarding");
  const { configured } = getSupabasePublicEnv();

  if (!configured) {
    return <SetupPanel />;
  }

  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const memberships = await getMemberships();
  const hasRestaurants = memberships.length > 0;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {t(hasRestaurants ? "addTitle" : "title")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(hasRestaurants ? "addSubtitle" : "subtitle")}
        </p>
      </div>

      <OnboardingForm hasRestaurants={hasRestaurants} />

      <p className="rounded-md border border-border bg-muted/50 px-4 py-3 text-xs text-muted-foreground">
        {t(hasRestaurants ? "addHint" : "invitedHint")}
      </p>
    </div>
  );
}

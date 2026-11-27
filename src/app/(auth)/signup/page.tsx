import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import {
  SignUpForm,
  type InviteSignupDetails,
} from "@/components/auth/signup-form";
import { Alert } from "@/components/ui/alert";
import { getCurrentUser } from "@/lib/auth/dal";
import { inviteTokenFromPath, safeAuthRedirectPath } from "@/lib/auth/redirect";
import { getSupabasePublicEnv } from "@/lib/env";
import { getInviteDetails } from "@/lib/staff/repository";

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; email?: string | string[] }>;
}) {
  const t = await getTranslations("auth");
  const common = await getTranslations("common");
  const { configured } = getSupabasePublicEnv();
  const query = await searchParams;
  const defaultEmail =
    typeof query.email === "string" ? query.email : (query.email?.[0] ?? null);
  const inviteToken = inviteTokenFromPath(safeAuthRedirectPath(query.next));
  const next = inviteToken
    ? safeAuthRedirectPath(query.next)
    : safeAuthRedirectPath(query.next ?? "/quick-start");
  let invite: InviteSignupDetails | null = null;

  if (inviteToken) {
    try {
      const details = await getInviteDetails(inviteToken);
      if (details?.status === "pending") {
        invite = {
          email: details.email,
          restaurantName: details.restaurantName,
        };
      }
    } catch {
      invite = null;
    }
  }

  if (configured) {
    const user = await getCurrentUser();
    if (user) {
      redirect(next);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {t(invite ? "inviteSignupTitle" : "signupTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {t(invite ? "inviteSignupSubtitle" : "signupSubtitle")}
        </p>
      </div>

      {inviteToken && !invite ? (
        <Alert variant="danger">{t("invalidInvite")}</Alert>
      ) : null}

      {configured ? (
        <SignUpForm next={next} invite={invite} defaultEmail={defaultEmail} />
      ) : (
        <Alert variant="warning">
          <p className="font-semibold">{common("setupRequired")}</p>
          <p className="mt-1">{common("setupHint")}</p>
        </Alert>
      )}
    </div>
  );
}

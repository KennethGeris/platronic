import { getTranslations } from "next-intl/server";
import { InviteAcceptForm } from "@/components/staff/invite-accept-form";
import { Alert } from "@/components/ui/alert";
import { getCurrentUser } from "@/lib/auth/dal";
import { getInviteDetails } from "@/lib/staff/repository";
import { isValidInviteToken } from "@/lib/staff/schemas";

function InviteShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl items-center justify-center px-4 py-10">
      <div className="w-full space-y-4">{children}</div>
    </main>
  );
}

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const t = await getTranslations("staffAdmin");

  if (!isValidInviteToken(token)) {
    return (
      <InviteShell>
        <h1 className="text-2xl font-bold tracking-tight">
          {t("invalidLinkTitle")}
        </h1>
        <Alert variant="danger">{t("invalidLinkHint")}</Alert>
      </InviteShell>
    );
  }

  let details;
  try {
    details = await getInviteDetails(token);
  } catch {
    details = null;
  }

  if (!details) {
    return (
      <InviteShell>
        <h1 className="text-2xl font-bold tracking-tight">
          {t("inviteUnavailableTitle")}
        </h1>
        <Alert variant="danger">{t("inviteUnavailableHint")}</Alert>
      </InviteShell>
    );
  }

  const user = await getCurrentUser();
  return (
    <InviteShell>
      <InviteAcceptForm
        token={token}
        details={details}
        currentUserEmail={user?.email ?? null}
        isSignedIn={Boolean(user)}
        timeZone={details.timezone || "UTC"}
      />
    </InviteShell>
  );
}

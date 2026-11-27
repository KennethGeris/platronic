import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { StaffManager } from "@/components/staff/staff-manager";
import { Alert } from "@/components/ui/alert";
import { notFound } from "next/navigation";
import { requireSession } from "@/lib/auth/dal";
import { canManageStaff } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  listStaffInvitations,
  listStaffMembers,
} from "@/lib/staff/repository";
import { buildInviteUrl, invitationStatus } from "@/lib/staff/schemas";

/** NEXT_PUBLIC_APP_URL is preferred; fall back to the current request host. */
async function resolveAppUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    "localhost:3000";
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host.startsWith("localhost") || host.startsWith("127.0.0.1")
      ? "http"
      : "https");

  return `${protocol}://${host}`;
}

export default async function StaffPage() {
  const session = await requireSession();
  if (!canAccessModule(session.role, "staff") || !canManageStaff(session.role)) {
    notFound();
  }

  const t = await getTranslations("staffAdmin");

  let members;
  let invitations;
  try {
    [members, invitations] = await Promise.all([
      listStaffMembers(session.restaurant.id),
      listStaffInvitations(session.restaurant.id),
    ]);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  const appUrl = await resolveAppUrl();
  const now = new Date();
  const invitationViews = invitations.map((invitation) => ({
    id: invitation.id,
    email: invitation.email,
    role: invitation.role,
    status: invitationStatus(invitation, now),
    expiresAt: invitation.expires_at,
    acceptedAt: invitation.accepted_at,
    revokedAt: invitation.revoked_at,
    createdAt: invitation.created_at,
    url: buildInviteUrl(appUrl, invitation.token),
  }));

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </header>
      <StaffManager
        members={members}
        invitations={invitationViews}
        currentUserId={session.user.id}
      />
    </div>
  );
}

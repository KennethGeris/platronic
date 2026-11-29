import { getTranslations } from "next-intl/server";
import { StaffManager } from "@/components/staff/staff-manager";
import { Alert } from "@/components/ui/alert";
import { notFound } from "next/navigation";
import { getPortalOriginFromHeaders } from "@/lib/app-url";
import { requireSession } from "@/lib/auth/dal";
import { canManageStaff } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  listStaffInvitations,
  listStaffMembers,
} from "@/lib/staff/repository";
import { buildInviteUrl, invitationStatus } from "@/lib/staff/schemas";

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

  let appUrl: string;
  try {
    appUrl = await getPortalOriginFromHeaders();
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }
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
        timeZone={session.restaurant.timezone || "UTC"}
      />
    </div>
  );
}

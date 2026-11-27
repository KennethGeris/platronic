"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getPortalOriginFromHeaders } from "@/lib/app-url";
import { getCurrentUser, requireSession, type ActiveSession } from "@/lib/auth/dal";
import { canManageStaff } from "@/lib/auth/roles";
import { setActiveRestaurantCookie } from "@/lib/auth/tenant-cookies";
import {
  acceptStaffInvitation,
  countActiveOwners,
  getInviteDetails,
  getStaffMembership,
  insertStaffInvitation,
  revokeStaffInvitation,
  setStaffActive,
  updateStaffRole,
} from "@/lib/staff/repository";
import {
  buildInviteUrl,
  canChangeStaffRole,
  canSetStaffActive,
  inviteExpiryFrom,
  inviteTokenSchema,
  isValidInviteToken,
  staffActiveInputSchema,
  staffInviteSchema,
  staffRoleUpdateSchema,
  staffMembershipInputSchema,
} from "@/lib/staff/schemas";
import type { AcceptInviteActionState, StaffActionState } from "@/lib/staff/types";

/** Every owner mutation derives the tenant from the server session. */
async function requireStaffOwner(): Promise<ActiveSession | null> {
  const session = await requireSession();
  return canManageStaff(session.role) ? session : null;
}

export async function inviteStaffAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const session = await requireStaffOwner();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = staffInviteSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  const token = randomBytes(24).toString("hex");
  if (!isValidInviteToken(token)) {
    return { error: "generic" };
  }

  try {
    await insertStaffInvitation(session.restaurant.id, {
      email: parsed.data.email,
      role: parsed.data.role,
      token,
      expiresAt: inviteExpiryFrom(),
      createdBy: session.user.id,
    });
    const inviteUrl = buildInviteUrl(await getPortalOriginFromHeaders(), token);
    revalidatePath("/staff");
    return {
      success: true,
      inviteUrl,
      invitationEmail: parsed.data.email,
    };
  } catch {
    return { error: "generic" };
  }
}

export async function changeStaffRoleAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const session = await requireStaffOwner();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = staffRoleUpdateSchema.safeParse({
    membershipId: formData.get("membershipId"),
    role: formData.get("role"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    const member = await getStaffMembership(
      session.restaurant.id,
      parsed.data.membershipId,
    );
    if (!member) {
      return { error: "invalidInput" };
    }

    const activeOwnerCount = await countActiveOwners(session.restaurant.id);
    if (
      !canChangeStaffRole({
        currentRole: member.role,
        nextRole: parsed.data.role,
        activeOwnerCount,
      })
    ) {
      return { error: "lastOwner" };
    }

    if (member.role !== parsed.data.role) {
      await updateStaffRole(
        session.restaurant.id,
        parsed.data.membershipId,
        parsed.data.role,
      );
    }
    revalidatePath("/staff");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function setStaffActiveAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const session = await requireStaffOwner();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = staffActiveInputSchema.safeParse({
    membershipId: formData.get("membershipId"),
    active: formData.get("active"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    const member = await getStaffMembership(
      session.restaurant.id,
      parsed.data.membershipId,
    );
    if (!member) {
      return { error: "invalidInput" };
    }

    const activeOwnerCount = await countActiveOwners(session.restaurant.id);
    if (
      !canSetStaffActive({
        currentRole: member.role,
        nextActive: parsed.data.active,
        activeOwnerCount,
      })
    ) {
      return { error: "lastOwner" };
    }

    if (member.is_active !== parsed.data.active) {
      await setStaffActive(
        session.restaurant.id,
        parsed.data.membershipId,
        parsed.data.active,
      );
    }
    revalidatePath("/staff");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function revokeStaffInvitationAction(
  _previous: StaffActionState,
  formData: FormData,
): Promise<StaffActionState> {
  const session = await requireStaffOwner();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = staffMembershipInputSchema.safeParse({
    membershipId: formData.get("invitationId"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    const revoked = await revokeStaffInvitation(
      session.restaurant.id,
      parsed.data.membershipId,
    );
    revalidatePath("/staff");
    return revoked ? { success: true } : { error: "invalidInput" };
  } catch {
    return { error: "generic" };
  }
}

/**
 * Public acceptance is not an owner mutation: the invite carries its own
 * secret, and the service role verifies the token and the signed-in email.
 */
export async function acceptStaffInvitationAction(
  _previous: AcceptInviteActionState,
  formData: FormData,
): Promise<AcceptInviteActionState> {
  const parsed = inviteTokenSchema.safeParse(formData.get("token"));
  if (!parsed.success) {
    return { error: "invalidInvite" };
  }

  const user = await getCurrentUser();
  if (!user) {
    return { error: "signInRequired" };
  }
  if (!user.email_confirmed_at) {
    return { error: "emailNotConfirmed" };
  }

  try {
    const result = await acceptStaffInvitation({
      token: parsed.data,
      userId: user.id,
      email: user.email ?? "",
    });
    if (!result.ok) {
      return { error: result.error };
    }
    // Land on the restaurant the user just joined, even with multiple memberships.
    const details = await getInviteDetails(parsed.data).catch(() => null);
    if (details?.restaurantId) {
      await setActiveRestaurantCookie(details.restaurantId);
    }
    revalidatePath("/staff");
    revalidatePath("/dashboard");
    revalidatePath(`/invite/${parsed.data}`);
    return { success: true, alreadyAccepted: result.alreadyAccepted };
  } catch {
    return { error: "generic" };
  }
}

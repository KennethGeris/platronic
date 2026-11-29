import type { MemberRole } from "@/types/database";

/** Owners may assign any role, but invitations can never create an owner. */
export type StaffRole = MemberRole;
export type InvitedRole = Exclude<StaffRole, "owner">;

export type StaffMemberView = {
  membershipId: string;
  userId: string;
  name: string;
  email: string;
  role: StaffRole;
  isActive: boolean;
  joinedAt: string;
};

/** Local row type; `staff_invitations` is intentionally not in database.ts yet. */
export type StaffInvitationRow = {
  id: string;
  restaurant_id: string;
  email: string;
  role: InvitedRole;
  token: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type StaffInvitationInsert = {
  id?: string;
  restaurant_id: string;
  email: string;
  role: InvitedRole;
  token: string;
  expires_at: string;
  accepted_at?: string | null;
  revoked_at?: string | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type StaffInvitationUpdate = {
  email?: string;
  role?: InvitedRole;
  token?: string;
  expires_at?: string;
  accepted_at?: string | null;
  revoked_at?: string | null;
  created_by?: string | null;
  updated_at?: string;
};

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export type StaffInvitationView = {
  id: string;
  email: string;
  role: InvitedRole;
  status: InvitationStatus;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  /** Absolute /invite/{token} URL for the owner's copy button. */
  url: string;
};

export type InviteDetailsView = {
  token: string;
  restaurantId: string;
  restaurantName: string;
  /** IANA timezone used to display the absolute expiry instant. */
  timezone: string | null;
  email: string;
  role: InvitedRole;
  expiresAt: string;
  status: InvitationStatus;
};

export type StaffActionState = {
  error?:
    | "invalidInput"
    | "forbidden"
    | "lastOwner"
    | "generic"
    | "loadError";
  success?: boolean;
  inviteUrl?: string;
  invitationEmail?: string;
};

export type AcceptInviteActionState = {
  error?:
    | "signInRequired"
    | "emailNotConfirmed"
    | "emailMismatch"
    | "invalidInvite"
    | "expired"
    | "revoked"
    | "generic";
  success?: boolean;
  alreadyAccepted?: boolean;
};

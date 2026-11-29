import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { MemberRole } from "@/types/database";
import { invitationStatus, isValidInviteToken, normalizeEmail } from "./schemas";
import type {
  AcceptInviteActionState,
  InviteDetailsView,
  InvitedRole,
  StaffInvitationInsert,
  StaffInvitationRow,
  StaffInvitationUpdate,
  StaffMemberView,
} from "./types";

/**
 * All owner-facing reads and writes take an explicit tenant id from the
 * server-side session and constrain every query with `restaurant_id`. RLS is the
 * backstop. The invitation table is not yet in database.ts, so only that table
 * is accessed through a local schema cast; no generated types are edited.
 */

type StaffInvitationsSchema = {
  public: {
    Tables: {
      staff_invitations: {
        Row: StaffInvitationRow;
        Insert: StaffInvitationInsert;
        Update: StaffInvitationUpdate;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

function asInvitationClient(client: unknown): SupabaseClient<StaffInvitationsSchema> {
  return client as SupabaseClient<StaffInvitationsSchema>;
}

type StaffMembershipRecord = {
  id: string;
  user_id: string;
  role: MemberRole;
  is_active: boolean;
};

type AdminClient = ReturnType<typeof createAdminClient>;

async function fetchProfileNames(
  admin: AdminClient,
  userIds: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (userIds.length === 0) {
    return names;
  }

  const { data, error } = await admin
    .from("profiles")
    .select("id, full_name")
    .in("id", userIds);
  if (error) {
    throw new Error(error.message);
  }

  for (const profile of data ?? []) {
    names.set(profile.id, profile.full_name?.trim() ?? "");
  }
  return names;
}

/** Auth emails live in auth.users, which is only reachable with the service role. */
async function fetchUserEmails(
  admin: AdminClient,
  userIds: string[],
): Promise<Map<string, string>> {
  const emails = new Map<string, string>();
  const wanted = new Set(userIds);
  if (wanted.size === 0) {
    return emails;
  }

  const perPage = 1000;
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(error.message);
    }

    for (const user of data.users) {
      if (wanted.has(user.id) && user.email) {
        emails.set(user.id, normalizeEmail(user.email));
      }
    }
    if (data.users.length < perPage || emails.size >= wanted.size) {
      break;
    }
  }
  return emails;
}

export async function listStaffMembers(tenantId: string): Promise<StaffMemberView[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("id, user_id, role, is_active, created_at")
    .eq("restaurant_id", tenantId)
    .order("created_at", { ascending: true });
  if (error) {
    throw new Error(error.message);
  }

  const rows = data ?? [];
  const admin = createAdminClient();
  const userIds = rows.map((row) => row.user_id);
  const [names, emails] = await Promise.all([
    fetchProfileNames(admin, userIds),
    fetchUserEmails(admin, userIds),
  ]);

  return rows.map((row) => {
    const email = emails.get(row.user_id) ?? "";
    const name = names.get(row.user_id)?.trim();
    return {
      membershipId: row.id,
      userId: row.user_id,
      name: name || email || row.user_id,
      email,
      role: row.role,
      isActive: row.is_active,
      joinedAt: row.created_at,
    };
  });
}

export async function getStaffMembership(
  tenantId: string,
  membershipId: string,
): Promise<StaffMembershipRecord | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("id, user_id, role, is_active")
    .eq("id", membershipId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data ?? null;
}

export async function countActiveOwners(tenantId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("memberships")
    .select("id", { head: true, count: "exact" })
    .eq("restaurant_id", tenantId)
    .eq("role", "owner")
    .eq("is_active", true);
  if (error) {
    throw new Error(error.message);
  }
  return count ?? 0;
}

export async function updateStaffRole(
  tenantId: string,
  membershipId: string,
  role: MemberRole,
): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .update({ role, updated_at: new Date().toISOString() })
    .eq("id", membershipId)
    .eq("restaurant_id", tenantId)
    .select("id");
  if (error) {
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new Error("Membership not found in this restaurant");
  }
}

export async function setStaffActive(
  tenantId: string,
  membershipId: string,
  isActive: boolean,
): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("memberships")
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq("id", membershipId)
    .eq("restaurant_id", tenantId)
    .select("id");
  if (error) {
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new Error("Membership not found in this restaurant");
  }
}

export async function listStaffInvitations(
  tenantId: string,
): Promise<StaffInvitationRow[]> {
  const supabase = asInvitationClient(await createClient());
  const { data, error } = await supabase
    .from("staff_invitations")
    .select("*")
    .eq("restaurant_id", tenantId)
    .order("created_at", { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

export type CreateStaffInvitationInput = {
  email: string;
  role: InvitedRole;
  token: string;
  expiresAt: string;
  createdBy: string;
};

export async function insertStaffInvitation(
  tenantId: string,
  input: CreateStaffInvitationInput,
): Promise<StaffInvitationRow> {
  const supabase = asInvitationClient(await createClient());
  const { data, error } = await supabase
    .from("staff_invitations")
    .insert({
      restaurant_id: tenantId,
      email: input.email,
      role: input.role,
      token: input.token,
      expires_at: input.expiresAt,
      created_by: input.createdBy,
    })
    .select("*")
    .single();
  if (error) {
    throw new Error(error.message);
  }
  return data;
}

export async function revokeStaffInvitation(
  tenantId: string,
  invitationId: string,
): Promise<boolean> {
  const supabase = asInvitationClient(await createClient());
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("staff_invitations")
    .update({ revoked_at: now, updated_at: now })
    .eq("id", invitationId)
    .eq("restaurant_id", tenantId)
    .is("revoked_at", null)
    .is("accepted_at", null)
    .select("id");
  if (error) {
    throw new Error(error.message);
  }
  return (data?.length ?? 0) > 0;
}

/** Read by secret token with the service role; anon has no invitations policy. */
export async function getInviteDetails(
  token: string,
): Promise<InviteDetailsView | null> {
  if (!isValidInviteToken(token)) {
    return null;
  }

  const admin = createAdminClient();
  const invitations = asInvitationClient(admin);
  const { data: invitation, error } = await invitations
    .from("staff_invitations")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!invitation) {
    return null;
  }

  const { data: restaurant, error: restaurantError } = await admin
    .from("restaurants")
    .select("name,timezone")
    .eq("id", invitation.restaurant_id)
    .maybeSingle();
  if (restaurantError) {
    throw new Error(restaurantError.message);
  }

  return {
    token: invitation.token,
    restaurantId: invitation.restaurant_id,
    restaurantName: restaurant?.name ?? "Platoric",
    timezone: restaurant?.timezone ?? null,
    email: invitation.email,
    role: invitation.role,
    expiresAt: invitation.expires_at,
    status: invitationStatus(invitation),
  };
}

export type AcceptInvitationInput = {
  token: string;
  userId: string;
  email: string;
};

export type AcceptInvitationResult =
  | { ok: true; alreadyAccepted: boolean }
  | {
      ok: false;
      error: NonNullable<AcceptInviteActionState["error"]>;
    };

type AcceptInvitationRpcResult = {
  ok: boolean;
  error?: NonNullable<AcceptInviteActionState["error"]>;
  alreadyAccepted?: boolean;
};

type AcceptInvitationRpcClient = {
  rpc(
    fn: "accept_staff_invitation",
    args: { p_token: string; p_user_id: string; p_email: string },
  ): Promise<{
    data: AcceptInvitationRpcResult | null;
    error: { message: string } | null;
  }>;
};

/**
 * Acceptance runs entirely inside a service-role Postgres function. Locking
 * and claiming the invitation happens in the same transaction as the membership
 * upsert, so a concurrent revoke/expiry can no longer leave a membership
 * behind. The token, expiry, revocation, and email are re-checked in SQL.
 */
export async function acceptStaffInvitation(
  input: AcceptInvitationInput,
): Promise<AcceptInvitationResult> {
  if (!isValidInviteToken(input.token) || !input.email.trim()) {
    return { ok: false, error: "invalidInvite" };
  }

  const admin = createAdminClient() as unknown as AcceptInvitationRpcClient;
  const { data, error } = await admin.rpc("accept_staff_invitation", {
    p_token: input.token,
    p_user_id: input.userId,
    p_email: normalizeEmail(input.email),
  });
  if (error || !data) {
    throw new Error(error?.message ?? "Invitation acceptance failed");
  }
  if (!data.ok) {
    return { ok: false, error: data.error ?? "generic" };
  }
  return { ok: true, alreadyAccepted: data.alreadyAccepted === true };
}

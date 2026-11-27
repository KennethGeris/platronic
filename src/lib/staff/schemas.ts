import { z } from "zod";
import type {
  InvitationStatus,
  InvitedRole,
  StaffInvitationRow,
  StaffRole,
} from "./types";

/** New invitations can never carry the owner role; promote existing members instead. */
export const INVITED_ROLES = [
  "manager",
  "server",
  "cashier",
  "kitchen",
] as const satisfies readonly InvitedRole[];

export const ASSIGNABLE_ROLES = [
  "owner",
  "manager",
  "server",
  "cashier",
  "kitchen",
] as const satisfies readonly StaffRole[];

export const INVITE_TTL_DAYS = 7;

/** Email identities are compared case-insensitively throughout the invite flow. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export const staffEmailSchema = z
  .string()
  .trim()
  .max(320)
  .pipe(z.email())
  .transform(normalizeEmail);

export const invitedRoleSchema = z.enum(INVITED_ROLES);
export const assignableRoleSchema = z.enum(ASSIGNABLE_ROLES);

export const inviteTokenSchema = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{48}$/, "Invalid invitation token");

export const staffInviteSchema = z.object({
  email: staffEmailSchema,
  role: invitedRoleSchema,
});

export const staffRoleUpdateSchema = z.object({
  membershipId: z.string().uuid(),
  role: assignableRoleSchema,
});

export const staffMembershipInputSchema = z.object({
  membershipId: z.string().uuid(),
});

export const staffActiveInputSchema = z.object({
  membershipId: z.string().uuid(),
  active: z
    .enum(["true", "false"])
    .transform((value) => value === "true"),
});

export const booleanFormValueSchema = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

export function isValidInviteToken(value: unknown): boolean {
  return typeof value === "string" && inviteTokenSchema.safeParse(value).success;
}

/** Absolute invite URL; accepts a configured origin with a trailing slash. */
export function buildInviteUrl(appUrl: string, token: string): string {
  const base = appUrl.trim().replace(/\/+$/, "");
  return `${base}/invite/${encodeURIComponent(token)}`;
}

export function inviteExpiryFrom(now: Date = new Date()): string {
  return new Date(
    now.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
}

type InvitationLike = Pick<
  StaffInvitationRow,
  "token" | "expires_at" | "accepted_at" | "revoked_at"
>;

export function isInvitationExpired(
  invitation: InvitationLike,
  now: Date = new Date(),
): boolean {
  const expiresAt = Date.parse(invitation.expires_at);
  return !Number.isFinite(expiresAt) || expiresAt <= now.getTime();
}

export function invitationStatus(
  invitation: InvitationLike,
  now: Date = new Date(),
): InvitationStatus {
  if (invitation.revoked_at) {
    return "revoked";
  }
  if (invitation.accepted_at) {
    return "accepted";
  }
  if (isInvitationExpired(invitation, now)) {
    return "expired";
  }
  return "pending";
}

export function canAcceptInvitation(
  invitation: InvitationLike,
  now: Date = new Date(),
): boolean {
  return (
    isValidInviteToken(invitation.token) &&
    invitationStatus(invitation, now) === "pending"
  );
}

export type RoleChangeGuardInput = {
  currentRole: StaffRole;
  nextRole: StaffRole;
  activeOwnerCount: number;
};

/** A demotion is refused when it would leave the restaurant with no active owner. */
export function canChangeStaffRole({
  currentRole,
  nextRole,
  activeOwnerCount,
}: RoleChangeGuardInput): boolean {
  if (
    !ASSIGNABLE_ROLES.includes(currentRole) ||
    !ASSIGNABLE_ROLES.includes(nextRole)
  ) {
    return false;
  }
  if (currentRole === "owner" && nextRole !== "owner") {
    return activeOwnerCount > 1;
  }
  return true;
}

export type ActiveChangeGuardInput = {
  currentRole: StaffRole;
  nextActive: boolean;
  activeOwnerCount: number;
};

/** Deactivating the last active owner is never allowed; reactivation is. */
export function canSetStaffActive({
  currentRole,
  nextActive,
  activeOwnerCount,
}: ActiveChangeGuardInput): boolean {
  if (currentRole === "owner" && !nextActive) {
    return activeOwnerCount > 1;
  }
  return true;
}

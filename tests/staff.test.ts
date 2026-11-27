import { describe, expect, it } from "vitest";
import {
  ASSIGNABLE_ROLES,
  INVITED_ROLES,
  buildInviteUrl,
  canAcceptInvitation,
  canChangeStaffRole,
  canSetStaffActive,
  invitationStatus,
  isValidInviteToken,
  normalizeEmail,
  staffInviteSchema,
} from "@/lib/staff/schemas";
import type { StaffInvitationRow } from "@/lib/staff/types";

const token = "a".repeat(48);
const now = new Date("2026-01-15T12:00:00.000Z");

function invitation(
  overrides: Partial<StaffInvitationRow> = {},
): StaffInvitationRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    restaurant_id: "22222222-2222-4222-8222-222222222222",
    email: "server@example.com",
    role: "server",
    token,
    expires_at: "2026-01-20T12:00:00.000Z",
    accepted_at: null,
    revoked_at: null,
    created_by: "33333333-3333-4333-8333-333333333333",
    created_at: "2026-01-14T12:00:00.000Z",
    updated_at: "2026-01-14T12:00:00.000Z",
    ...overrides,
  };
}

describe("email normalization", () => {
  it("trims whitespace and lowercases the domain and local part", () => {
    expect(normalizeEmail("  Server@Example.COM  ")).toBe("server@example.com");
  });

  it("normalizes invitations through the schema", () => {
    const parsed = staffInviteSchema.safeParse({
      email: "  Cashier@Example.com ",
      role: "cashier",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        email: "cashier@example.com",
        role: "cashier",
      });
    }
  });

  it("rejects malformed addresses", () => {
    expect(staffInviteSchema.safeParse({ email: "not-an-email", role: "server" }).success).toBe(
      false,
    );
  });
});

describe("invited roles", () => {
  it("allows exactly the four non-owner staff roles", () => {
    expect(INVITED_ROLES).toEqual(["manager", "server", "cashier", "kitchen"]);
    for (const role of INVITED_ROLES) {
      expect(staffInviteSchema.safeParse({ email: "a@b.com", role }).success).toBe(
        true,
      );
    }
  });

  it("rejects owner and unknown roles in invitations", () => {
    expect(
      staffInviteSchema.safeParse({ email: "a@b.com", role: "owner" }).success,
    ).toBe(false);
    expect(
      staffInviteSchema.safeParse({ email: "a@b.com", role: "chef" }).success,
    ).toBe(false);
  });

  it("keeps owner available for changing an existing member's role", () => {
    expect(ASSIGNABLE_ROLES).toContain("owner");
  });
});

describe("invite token and expiry validation", () => {
  it("accepts only the 48-character hex token format", () => {
    expect(isValidInviteToken(token)).toBe(true);
    expect(isValidInviteToken("TOKEN")).toBe(false);
    expect(isValidInviteToken(`../${token}`)).toBe(false);
  });

  it("builds an absolute invite URL and strips trailing slashes", () => {
    expect(buildInviteUrl("https://example.com/", token)).toBe(
      `https://example.com/invite/${token}`,
    );
  });

  it("treats only unclaimed, unrevoked, unexpired tokens as acceptable", () => {
    expect(canAcceptInvitation(invitation(), now)).toBe(true);
    expect(invitationStatus(invitation(), now)).toBe("pending");

    expect(
      canAcceptInvitation(invitation({ expires_at: now.toISOString() }), now),
    ).toBe(false);
    expect(
      invitationStatus(invitation({ expires_at: now.toISOString() }), now),
    ).toBe("expired");
    expect(
      canAcceptInvitation(invitation({ revoked_at: now.toISOString() }), now),
    ).toBe(false);
    expect(
      canAcceptInvitation(invitation({ accepted_at: now.toISOString() }), now),
    ).toBe(false);
    expect(
      canAcceptInvitation(invitation({ token: "short" }), now),
    ).toBe(false);
  });
});

describe("last active owner guard", () => {
  it("refuses to demote or deactivate the last active owner", () => {
    expect(
      canChangeStaffRole({
        currentRole: "owner",
        nextRole: "server",
        activeOwnerCount: 1,
      }),
    ).toBe(false);
    expect(
      canSetStaffActive({
        currentRole: "owner",
        nextActive: false,
        activeOwnerCount: 1,
      }),
    ).toBe(false);
  });

  it("allows those changes when another owner remains active", () => {
    expect(
      canChangeStaffRole({
        currentRole: "owner",
        nextRole: "manager",
        activeOwnerCount: 2,
      }),
    ).toBe(true);
    expect(
      canSetStaffActive({
        currentRole: "owner",
        nextActive: false,
        activeOwnerCount: 2,
      }),
    ).toBe(true);
  });

  it("allows promoting a member and changing non-owner roles", () => {
    expect(
      canChangeStaffRole({
        currentRole: "server",
        nextRole: "owner",
        activeOwnerCount: 1,
      }),
    ).toBe(true);
    expect(
      canChangeStaffRole({
        currentRole: "server",
        nextRole: "cashier",
        activeOwnerCount: 1,
      }),
    ).toBe(true);
    expect(
      canSetStaffActive({
        currentRole: "server",
        nextActive: false,
        activeOwnerCount: 1,
      }),
    ).toBe(true);
  });
});

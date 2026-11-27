import type { MemberRole } from "@/types/database";

export const ALL_ROLES: MemberRole[] = [
  "owner",
  "manager",
  "server",
  "cashier",
  "kitchen",
];

const RANK: Record<MemberRole, number> = {
  owner: 50,
  manager: 40,
  cashier: 30,
  server: 20,
  kitchen: 10,
};

export function isMemberRole(value: unknown): value is MemberRole {
  return typeof value === "string" && ALL_ROLES.includes(value as MemberRole);
}

/** True when the user's role is at least the minimum role's rank. */
export function atLeastRole(role: MemberRole, minimum: MemberRole): boolean {
  return RANK[role] >= RANK[minimum];
}

export function hasRole(role: MemberRole, allowed: MemberRole[]): boolean {
  return allowed.includes(role);
}

export function canManageRestaurant(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager"]);
}

export function canManageStaff(role: MemberRole): boolean {
  return role === "owner";
}

export function canEditMenu(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager"]);
}

export function canManageInventory(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager"]);
}

export function canTakeOrders(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "server", "cashier"]);
}

export function canRecordPayments(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "cashier"]);
}

export function canViewReports(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager"]);
}

export function canManageReservations(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "server"]);
}

export function canEditFloorPlan(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager"]);
}

export function canViewLiveFloor(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "server", "cashier"]);
}

export function canManageTableSession(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "server", "cashier"]);
}

export function canViewBillTotals(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "cashier"]);
}

export function canEditBillSplits(role: MemberRole): boolean {
  return hasRole(role, ["owner", "manager", "server", "cashier"]);
}

/** Kitchen staff land directly on their station; everyone else starts at the overview. */
export function landingPathForRole(role: MemberRole): "/kitchen" | "/dashboard" {
  return role === "kitchen" ? "/kitchen" : "/dashboard";
}

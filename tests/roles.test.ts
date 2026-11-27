import { describe, expect, it } from "vitest";
import {
  atLeastRole,
  canEditMenu,
  canManageInventory,
  canManageStaff,
  canRecordPayments,
  canTakeOrders,
  canViewReports,
  isMemberRole,
  landingPathForRole,
} from "@/lib/auth/roles";

describe("role hierarchy", () => {
  it("compares roles by rank", () => {
    expect(atLeastRole("owner", "manager")).toBe(true);
    expect(atLeastRole("manager", "cashier")).toBe(true);
    expect(atLeastRole("server", "manager")).toBe(false);
    expect(atLeastRole("kitchen", "server")).toBe(false);
  });

  it("validates role strings", () => {
    expect(isMemberRole("owner")).toBe(true);
    expect(isMemberRole("admin")).toBe(false);
    expect(isMemberRole(null)).toBe(false);
  });
});

describe("permissions", () => {
  it("only owners manage staff", () => {
    expect(canManageStaff("owner")).toBe(true);
    expect(canManageStaff("manager")).toBe(false);
  });

  it("managers and owners edit the menu", () => {
    expect(canEditMenu("owner")).toBe(true);
    expect(canEditMenu("manager")).toBe(true);
    expect(canEditMenu("server")).toBe(false);
  });

  it("cashiers can take payments", () => {
    expect(canRecordPayments("cashier")).toBe(true);
    expect(canRecordPayments("kitchen")).toBe(false);
  });

  it("servers can take orders but not view reports", () => {
    expect(canTakeOrders("server")).toBe(true);
    expect(canViewReports("server")).toBe(false);
  });

  it("restricts financial reports and inventory to management", () => {
    expect(canViewReports("owner")).toBe(true);
    expect(canViewReports("manager")).toBe(true);
    expect(canViewReports("cashier")).toBe(false);
    expect(canViewReports("kitchen")).toBe(false);
    expect(canManageInventory("owner")).toBe(true);
    expect(canManageInventory("kitchen")).toBe(false);
    expect(canManageInventory("cashier")).toBe(false);
  });

  it("sends kitchen staff straight to their station", () => {
    expect(landingPathForRole("kitchen")).toBe("/kitchen");
    for (const role of ["owner", "manager", "server", "cashier"] as const) {
      expect(landingPathForRole(role)).toBe("/dashboard");
    }
  });
});

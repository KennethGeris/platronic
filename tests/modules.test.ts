import { describe, expect, it } from "vitest";
import { canAccessModule, modulesForRole } from "@/lib/modules/access";
import { isModuleId, MODULES } from "@/lib/modules/registry";

describe("module registry", () => {
  it("exposes one definition per route", () => {
    expect(new Set(MODULES.map((entry) => entry.id)).size).toBe(MODULES.length);
    expect(isModuleId("orders")).toBe(true);
    expect(isModuleId("floorPlan")).toBe(true);
    expect(isModuleId("floor")).toBe(true);
    expect(isModuleId("ai-phone")).toBe(false);
  });

  it("hides management modules from servers and kitchen staff", () => {
    const serverModules = modulesForRole("server").map((entry) => entry.id);
    expect(serverModules).toContain("orders");
    expect(serverModules).toContain("floor");
    expect(serverModules).not.toContain("floorPlan");
    expect(serverModules).toContain("menu");
    expect(serverModules).not.toContain("staff");
    expect(serverModules).not.toContain("reports");
    expect(serverModules).not.toContain("settings");
    expect(serverModules).not.toContain("inventory");

    // Kitchen staff get a single-station view, not a back-office dashboard.
    const kitchenModules = modulesForRole("kitchen").map((entry) => entry.id);
    expect(kitchenModules).toEqual(["kitchen"]);
  });

  it("gives management the floor plan and front of house the live floor", () => {
    const managerModules = modulesForRole("manager").map((entry) => entry.id);
    expect(managerModules).toContain("floorPlan");
    expect(managerModules).toContain("floor");

    const cashierModules = modulesForRole("cashier").map((entry) => entry.id);
    expect(cashierModules).toContain("floor");
    expect(cashierModules).not.toContain("floorPlan");
  });

  it("keeps only the live floor in Operations", () => {
    const floorModules = MODULES.filter(
      (entry) => entry.id === "floorPlan" || entry.id === "floor",
    );
    expect(floorModules).toHaveLength(2);
    for (const entry of floorModules) {
      expect(entry.defaultEnabled).toBe(true);
      expect(entry.core).toBe(false);
      expect(entry.phase).toBe("6");
    }
    expect(MODULES.find((entry) => entry.id === "floorPlan")).toMatchObject({
      group: "groupConfiguration",
      href: "/floor-plan",
      labelKey: "floorPlan",
      allowedRoles: ["owner", "manager"],
    });
    expect(MODULES.find((entry) => entry.id === "floor")).toMatchObject({
      group: "groupOperations",
      href: "/floor",
      labelKey: "floor",
      allowedRoles: ["owner", "manager", "server", "cashier"],
    });
  });

  it("groups the floor plan and tables configuration modules", () => {
    expect(MODULES.find((entry) => entry.id === "floorPlan")?.group).toBe(
      "groupConfiguration",
    );
    expect(MODULES.find((entry) => entry.id === "tables")).toMatchObject({
      group: "groupConfiguration",
      href: "/tables",
      labelKey: "tables",
    });
    expect(
      MODULES.filter((entry) => entry.group === "groupConfiguration").map(
        (entry) => entry.id,
      ),
    ).toEqual(["floorPlan", "tables"]);
  });

  it("gives owners access to every module", () => {
    expect(modulesForRole("owner").map((entry) => entry.id)).toEqual(
      MODULES.map((entry) => entry.id),
    );
  });

  it("supports an enabled-module override without breaking core modules", () => {
    const enabled = ["orders"] as const;
    expect(canAccessModule("owner", "orders", enabled)).toBe(true);
    expect(canAccessModule("owner", "reports", enabled)).toBe(false);
    expect(canAccessModule("kitchen", "dashboard", enabled)).toBe(false);
    expect(canAccessModule("owner", "dashboard", enabled)).toBe(true);
    expect(modulesForRole("owner", enabled).map((entry) => entry.id)).toEqual([
      "dashboard",
      "orders",
    ]);
  });

  it("denies unknown modules", () => {
    expect(canAccessModule("owner", "unknown" as never)).toBe(false);
  });
});

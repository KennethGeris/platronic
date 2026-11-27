import { describe, expect, it } from "vitest";
import { canAccessModule, modulesForRole } from "@/lib/modules/access";
import { isModuleId, MODULES } from "@/lib/modules/registry";

describe("module registry", () => {
  it("exposes one definition per route", () => {
    expect(new Set(MODULES.map((module) => module.id)).size).toBe(MODULES.length);
    expect(isModuleId("orders")).toBe(true);
    expect(isModuleId("ai-phone")).toBe(false);
  });

  it("hides management modules from servers and kitchen staff", () => {
    const serverModules = modulesForRole("server").map((module) => module.id);
    expect(serverModules).toContain("orders");
    expect(serverModules).toContain("menu");
    expect(serverModules).not.toContain("staff");
    expect(serverModules).not.toContain("reports");
    expect(serverModules).not.toContain("settings");
    expect(serverModules).not.toContain("inventory");

    // Kitchen staff get a single-station view, not a back-office dashboard.
    const kitchenModules = modulesForRole("kitchen").map((module) => module.id);
    expect(kitchenModules).toEqual(["kitchen"]);
  });

  it("gives owners access to every module", () => {
    expect(modulesForRole("owner").map((module) => module.id)).toEqual(
      MODULES.map((module) => module.id),
    );
  });

  it("supports an enabled-module override without breaking core modules", () => {
    const enabled = ["orders"] as const;
    expect(canAccessModule("owner", "orders", enabled)).toBe(true);
    expect(canAccessModule("owner", "reports", enabled)).toBe(false);
    expect(canAccessModule("kitchen", "dashboard", enabled)).toBe(false);
    expect(canAccessModule("owner", "dashboard", enabled)).toBe(true);
    expect(modulesForRole("owner", enabled).map((module) => module.id)).toEqual([
      "dashboard",
      "orders",
    ]);
  });

  it("denies unknown modules", () => {
    expect(canAccessModule("owner", "unknown" as never)).toBe(false);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";

const { loaders } = vi.hoisted(() => ({
  loaders: {
    hours: vi.fn(async () => []),
    closures: vi.fn(async () => []),
  },
}));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

vi.mock("@/lib/auth/dal", () => ({
  requireSession: async () => ({
    role: "owner",
    restaurant: {
      id: TENANT_ID,
      name: "Test Diner",
      is_published: true,
      payment_methods_enabled: ["cash", "interac"],
    },
  }),
}));

vi.mock("@/lib/settings/opening-hours-repository", () => ({
  getRestaurantOpeningHours: loaders.hours,
  getRestaurantClosures: loaders.closures,
}));

import SettingsPage from "@/app/(app)/settings/page";

describe("settings opening-hours load failures", () => {
  beforeEach(() => {
    loaders.hours.mockResolvedValue([]);
    loaders.closures.mockResolvedValue([]);
  });

  it("surfaces a query outage instead of rendering default hours", async () => {
    loaders.hours.mockRejectedValue(
      Object.assign(new Error("hours failed"), { code: "500" }),
    );

    await expect(SettingsPage()).rejects.toThrow("hours failed");
  });

  it("still falls back to defaults when migration 0013 is missing", async () => {
    loaders.hours.mockRejectedValue(
      Object.assign(new Error("relation does not exist"), { code: "42P01" }),
    );

    await expect(SettingsPage()).resolves.toBeTruthy();
  });

  it("renders normally when hours load succeeds", async () => {
    await expect(SettingsPage()).resolves.toBeTruthy();
  });
});

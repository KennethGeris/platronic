import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";

const { sessionRef } = vi.hoisted(() => ({
  sessionRef: {
    current: {
      role: "owner" as const,
      restaurant: {
        id: "11111111-1111-4111-8111-111111111111",
        payment_methods_enabled: ["cash", "interac"] as string[] | null,
      },
    },
  },
}));

vi.mock("next-intl/server", () => ({
  getLocale: async () => "en",
  getTranslations: async () => (key: string) => key,
}));

vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

vi.mock("@/lib/auth/dal", () => ({
  requireSession: async () => sessionRef.current,
}));

vi.mock("@/lib/floor-plans/repository", () => ({
  getFloorSnapshot: async () => ({ restaurantId: TENANT_ID }),
}));

vi.mock("@/lib/auth/redact-money", () => ({
  redactFloorSnapshotAmounts: (snapshot: unknown) => snapshot,
}));

vi.mock("@/components/floor-plans/live-floor-view", () => ({
  LiveFloorView: () => null,
}));

import FloorPage from "@/app/(app)/floor/page";

describe("floor page payment methods", () => {
  beforeEach(() => {
    sessionRef.current.restaurant.payment_methods_enabled = [
      "cash",
      "interac",
    ];
  });

  it.each([
    { enabled: ["cash"], expected: ["cash"] },
    { enabled: ["interac"], expected: ["interac"] },
    { enabled: ["cash", "card"], expected: ["cash"] },
    { enabled: null, expected: ["cash", "interac"] },
  ])("passes only enabled counter methods to the live floor", async ({
    enabled,
    expected,
  }) => {
    sessionRef.current.restaurant.payment_methods_enabled = enabled;

    const element = (await FloorPage()) as {
      props: { paymentMethods: string[] };
    };

    expect(element.props.paymentMethods).toEqual(expected);
  });
});

import { describe, expect, it } from "vitest";
import {
  isValidRestaurantId,
  selectActiveMembership,
} from "@/lib/auth/tenant";
import type { MembershipWithRestaurant } from "@/types/database";

const RESTAURANT_A = "11111111-1111-4111-8111-111111111111";
const RESTAURANT_B = "22222222-2222-4222-8222-222222222222";

function makeMembership(
  restaurantId: string,
  name: string,
  options: { isActive?: boolean; hasRestaurant?: boolean } = {},
): MembershipWithRestaurant {
  return {
    id: `${restaurantId}-membership`,
    restaurant_id: restaurantId,
    user_id: "user-1",
    role: "owner",
    pin_hash: null,
    is_active: options.isActive ?? true,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    restaurants:
      options.hasRestaurant === false
        ? null
        : {
            id: restaurantId,
            name,
            slug: name.toLowerCase(),
            currency: "CAD",
            timezone: "America/Toronto",
            default_locale: "en",
            address: null,
            phone: null,
            is_published: false,
            default_tax_rate_bps: 500,
            payment_methods_enabled: ["cash", "interac"],
            pos_mode: "demo",
            created_at: "2026-01-01T00:00:00Z",
            updated_at: "2026-01-01T00:00:00Z",
          },
  };
}

describe("active restaurant id", () => {
  it("accepts UUIDs and rejects anything else", () => {
    expect(isValidRestaurantId(RESTAURANT_A)).toBe(true);
    expect(isValidRestaurantId("not-a-uuid")).toBe(false);
    expect(isValidRestaurantId("")).toBe(false);
    expect(isValidRestaurantId(null)).toBe(false);
    expect(isValidRestaurantId(undefined)).toBe(false);
  });
});

describe("tenant selection", () => {
  const memberships = [
    makeMembership(RESTAURANT_A, "Bistro A"),
    makeMembership(RESTAURANT_B, "Bistro B"),
  ];

  it("selects the restaurant named by the cookie", () => {
    expect(selectActiveMembership(memberships, RESTAURANT_B)?.restaurant_id).toBe(
      RESTAURANT_B,
    );
  });

  it("falls back to the first membership for a stale or forged cookie", () => {
    expect(
      selectActiveMembership(memberships, "33333333-3333-4333-8333-333333333333")
        ?.restaurant_id,
    ).toBe(RESTAURANT_A);
    expect(selectActiveMembership(memberships, "<script>")?.restaurant_id).toBe(
      RESTAURANT_A,
    );
  });

  it("ignores inactive memberships and missing restaurants", () => {
    const usable = makeMembership(RESTAURANT_B, "Bistro B");
    const unavailable = [
      makeMembership(RESTAURANT_A, "Closed", { isActive: false }),
      makeMembership(RESTAURANT_B, "Deleted", { hasRestaurant: false }),
    ];

    expect(selectActiveMembership(unavailable, RESTAURANT_A)).toBeNull();
    expect(selectActiveMembership(unavailable, RESTAURANT_B)).toBeNull();
    expect(selectActiveMembership([...unavailable, usable], RESTAURANT_B)?.restaurant_id).toBe(
      RESTAURANT_B,
    );
  });

  it("returns null without any usable membership", () => {
    expect(selectActiveMembership([], RESTAURANT_A)).toBeNull();
  });
});

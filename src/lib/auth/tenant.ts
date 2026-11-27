import type { MembershipWithRestaurant } from "@/types/database";

/** Cookie that records which restaurant a user is currently working in. */
export const ACTIVE_RESTAURANT_COOKIE = "ct_active_restaurant";
export const ACTIVE_RESTAURANT_MAX_AGE = 60 * 60 * 24 * 365;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidRestaurantId(
  value: string | null | undefined,
): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/**
 * Pick the active tenant from the memberships the user actually has. A stale
 * or forged cookie value never selects a restaurant — it falls back to the
 * first available membership.
 */
export function selectActiveMembership(
  memberships: MembershipWithRestaurant[],
  requestedRestaurantId: string | null | undefined,
): MembershipWithRestaurant | null {
  const available = memberships.filter(
    (membership) => membership.is_active && membership.restaurants !== null,
  );

  if (isValidRestaurantId(requestedRestaurantId)) {
    const requested = available.find(
      (membership) => membership.restaurant_id === requestedRestaurantId,
    );
    if (requested) {
      return requested;
    }
  }

  return available[0] ?? null;
}

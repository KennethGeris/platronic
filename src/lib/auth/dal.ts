import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isSignedOutAuthError } from "./errors";
import { getActiveRestaurantCookie } from "./tenant-cookies";
import { selectActiveMembership } from "./tenant";
import type {
  MemberRole,
  MembershipWithRestaurant,
  RestaurantRow,
} from "@/types/database";

export type ActiveSession = {
  user: User;
  membership: MembershipWithRestaurant;
  memberships: MembershipWithRestaurant[];
  restaurant: RestaurantRow;
  role: MemberRole;
};

/**
 * Request-scoped auth reads. `cache` dedupes within a single render pass so a
 * layout, page, and server component can all call these helpers cheaply.
 */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      if (isSignedOutAuthError(error)) {
        return null;
      }
      throw error;
    }
    return data.user;
  } catch (error) {
    // Only a confirmed missing/invalid session means "signed out". Config and
    // network failures must reach an error boundary, not a login redirect.
    if (isSignedOutAuthError(error)) {
      return null;
    }
    throw error instanceof Error ? error : new Error(String(error));
  }
});

export const getMemberships = cache(
  async (): Promise<MembershipWithRestaurant[]> => {
    try {
      // Do not rely on RLS alone here: an unscoped read would let another
      // tenant's membership become the active role when the cookie is stale.
      const user = await getCurrentUser();
      if (!user) {
        return [];
      }

      const supabase = await createClient();
      const { data: rows, error } = await supabase
        .from("memberships")
        .select("*")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .order("created_at", { ascending: true });

      // Supabase reports query failures as `{ data: null, error }`. Treat a
      // real query error as an operational failure; only a successful query
      // that genuinely found no active memberships should mean "no tenant".
      if (error) {
        throw new Error(error.message);
      }
      if (!rows || rows.length === 0) {
        return [];
      }

      const restaurantIds = rows.map((row) => row.restaurant_id);
      const { data: restaurants, error: restaurantsError } = await supabase
        .from("restaurants")
        .select("*")
        .in("id", restaurantIds);

      if (restaurantsError) {
        throw new Error(restaurantsError.message);
      }

      const byId = new Map(
        (restaurants ?? []).map((restaurant) => [restaurant.id, restaurant]),
      );

      return rows.map((row) => ({
        ...row,
        restaurants: byId.get(row.restaurant_id) ?? null,
      }));
    } catch (error) {
      // Programming/configuration errors (for example an unconfigured
      // Supabase client) must not look like an empty tenant list.
      throw error instanceof Error ? error : new Error(String(error));
    }
  },
);

export const getActiveSession = cache(
  async (): Promise<ActiveSession | null> => {
    const user = await getCurrentUser();
    if (!user) {
      return null;
    }

    const memberships = await getMemberships();
    const requestedRestaurantId = await getActiveRestaurantCookie();
    const membership = selectActiveMembership(
      memberships,
      requestedRestaurantId,
    );

    if (!membership || !membership.restaurants) {
      return null;
    }

    return {
      user,
      membership,
      memberships,
      restaurant: membership.restaurants,
      role: membership.role,
    };
  },
);

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export async function requireSession(): Promise<ActiveSession> {
  await requireUser();
  const session = await getActiveSession();

  if (!session) {
    redirect("/onboarding");
  }

  return session;
}

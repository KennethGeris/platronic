import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { slugify, withSlugSuffix } from "@/lib/slug";
import type { Database, RestaurantRow } from "@/types/database";

type AdminClient = SupabaseClient<Database>;

/**
 * Create a restaurant and attach the user as owner. Retries with a random slug
 * suffix on a unique-constraint collision. Rolls back the restaurant if the
 * membership insert fails.
 */
export async function createRestaurantForOwner(
  admin: AdminClient,
  userId: string,
  input: { name: string; slug?: string; ownerName?: string },
): Promise<RestaurantRow> {
  const base = slugify(input.slug || input.name);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const slug =
      attempt === 0
        ? base
        : withSlugSuffix(base, crypto.randomUUID().slice(0, 6));

    const { data: restaurant, error } = await admin
      .from("restaurants")
      .insert({ name: input.name, slug })
      .select("*")
      .single();

    if (!error && restaurant) {
      const { error: membershipError } = await admin
        .from("memberships")
        .insert({
          restaurant_id: restaurant.id,
          user_id: userId,
          role: "owner",
        });

      if (membershipError) {
        await admin.from("restaurants").delete().eq("id", restaurant.id);
        throw membershipError;
      }

      if (input.ownerName) {
        await admin
          .from("profiles")
          .upsert({ id: userId, full_name: input.ownerName });
      }

      return restaurant;
    }

    if (error?.code !== "23505") {
      throw error;
    }
  }

  throw new Error("Could not create a unique restaurant slug");
}

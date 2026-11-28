import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { ClosureInput, WeeklyHourInput } from "@/lib/hours/schedule";
import type {
  RestaurantClosureRow,
  RestaurantOpeningHourRow,
} from "@/types/database";

/** All reads and writes are scoped to the tenant from the active session. */
export async function getRestaurantOpeningHours(
  tenantId: string,
): Promise<RestaurantOpeningHourRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("restaurant_opening_hours")
    .select("restaurant_id,weekday,open_time,close_time,is_closed")
    .eq("restaurant_id", tenantId)
    .order("weekday", { ascending: true });

  if (error) {
    throw error;
  }
  return data ?? [];
}

export async function getRestaurantClosures(
  tenantId: string,
): Promise<RestaurantClosureRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("restaurant_closures")
    .select("id,restaurant_id,starts_on,ends_on,reason,created_at,updated_at")
    .eq("restaurant_id", tenantId)
    .order("starts_on", { ascending: true });

  if (error) {
    throw error;
  }
  return data ?? [];
}

export async function saveRestaurantOpeningHours(
  tenantId: string,
  hours: readonly WeeklyHourInput[],
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("restaurant_opening_hours")
    .upsert(
      hours.map((hour) => ({
        restaurant_id: tenantId,
        weekday: hour.weekday,
        open_time: hour.openTime,
        close_time: hour.closeTime,
        is_closed: hour.isClosed,
      })),
      { onConflict: "restaurant_id,weekday" },
    );

  if (error) {
    throw error;
  }
}

export async function addRestaurantClosure(
  tenantId: string,
  input: ClosureInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("restaurant_closures").insert({
    restaurant_id: tenantId,
    starts_on: input.startsOn,
    ends_on: input.endsOn,
    reason: input.reason?.trim() || null,
  });

  if (error) {
    throw error;
  }
}

export async function removeRestaurantClosure(
  tenantId: string,
  closureId: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("restaurant_closures")
    .delete()
    .eq("restaurant_id", tenantId)
    .eq("id", closureId);

  if (error) {
    throw error;
  }
}

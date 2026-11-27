import "server-only";

import { BOOKING_DAY_COUNT, addDaysToDateString } from "@/lib/bookings/dates";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  RestaurantClosureRow,
  RestaurantOpeningHourRow,
} from "@/types/database";
import {
  getDaySchedule,
  normalizeWeeklyHours,
  type ClosureInput,
  type DaySchedule,
  type WeeklyHourInput,
} from "./schedule";

export type PublicSchedule = {
  weeklyHours: WeeklyHourInput[];
  closures: ClosureInput[];
  today: DaySchedule;
};

/** Reads staff-managed hours through the service role for public pages. */
export async function loadPublicSchedule(
  restaurantId: string,
  date: string,
): Promise<PublicSchedule> {
  const supabase = createAdminClient();
  const [hoursResult, closuresResult] = await Promise.all([
    supabase
      .from("restaurant_opening_hours")
      .select("restaurant_id,weekday,open_time,close_time,is_closed")
      .eq("restaurant_id", restaurantId),
    supabase
      .from("restaurant_closures")
      .select("id,restaurant_id,closed_on,reason,created_at,updated_at")
      .eq("restaurant_id", restaurantId)
      .gte("closed_on", date)
      .lte("closed_on", addDaysToDateString(date, BOOKING_DAY_COUNT - 1)),
  ]);

  const rows: RestaurantOpeningHourRow[] = hoursResult.data ?? [];
  const closureRows: RestaurantClosureRow[] = closuresResult.data ?? [];
  const weeklyHours = normalizeWeeklyHours(rows);
  const closures: ClosureInput[] = closureRows.map((row) => ({
    closedOn: row.closed_on,
    reason: row.reason,
  }));

  return {
    weeklyHours,
    closures,
    today: getDaySchedule(weeklyHours, closures, date),
  };
}

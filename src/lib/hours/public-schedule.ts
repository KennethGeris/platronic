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
  const endDate = addDaysToDateString(date, BOOKING_DAY_COUNT - 1);
  const [hoursResult, closuresResult] = await Promise.all([
    supabase
      .from("restaurant_opening_hours")
      .select("restaurant_id,weekday,open_time,close_time,is_closed")
      .eq("restaurant_id", restaurantId),
    supabase
      .from("restaurant_closures")
      .select("id,restaurant_id,starts_on,ends_on,reason,created_at,updated_at")
      .eq("restaurant_id", restaurantId)
      .lte("starts_on", endDate)
      .gte("ends_on", date),
  ]);

  // Supabase reports query failures as `{ data: null, error }`. Falling back
  // to the legacy 10:00–22:00 week on an outage would advertise hours the
  // restaurant never configured; surface an explicit unavailable state.
  const queryErrors = [hoursResult.error, closuresResult.error].filter(
    (error): error is NonNullable<typeof error> => Boolean(error),
  );
  if (queryErrors.length > 0) {
    return {
      weeklyHours: [],
      closures: [],
      today: { windows: [], closed: false, reason: null, unavailable: true },
    };
  }

  const rows: RestaurantOpeningHourRow[] = hoursResult.data ?? [];
  const closureRows: RestaurantClosureRow[] = closuresResult.data ?? [];
  const weeklyHours = normalizeWeeklyHours(rows);
  const closures: ClosureInput[] = closureRows.map((row) => ({
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    reason: row.reason,
  }));

  return {
    weeklyHours,
    closures,
    today: getDaySchedule(weeklyHours, closures, date),
  };
}

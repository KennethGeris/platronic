import "server-only";

import { fetchAllPages } from "@/lib/reports/pagination";
import { createClient } from "@/lib/supabase/server";
import type {
  DiningTableRow,
  ReservationRow,
  ReservationStatus,
} from "@/types/database";
import { ACTIVE_RESERVATION_STATUSES } from "./schemas";
import type {
  ReservationConflictRow,
  ReservationTable,
  ReservationWithTable,
  ReservationWrite,
} from "./types";

/**
 * Reservation reads and writes take an explicit tenant id from the active
 * server session. Every query filters by restaurant_id; RLS is the backstop.
 */

export async function listReservations(
  tenantId: string,
): Promise<ReservationWithTable[]> {
  const supabase = await createClient();
  // A fixed limit would show only the oldest history once a restaurant has
  // more than 250 bookings, hiding every new reservation. Walk all pages so
  // the upcoming/past split always sees the complete tenant list.
  const [reservations, tablesResult] = await Promise.all([
    fetchAllPages<ReservationRow>((from, to) =>
      supabase
        .from("reservations")
        .select("*")
        .eq("restaurant_id", tenantId)
        .order("reserved_at", { ascending: true })
        .range(from, to),
    ),
    supabase
      .from("dining_tables")
      .select("id,label,seats")
      .eq("restaurant_id", tenantId),
  ]);

  if (tablesResult.error) {
    throw new Error(tablesResult.error.message);
  }

  const tablesById = new Map(
    (tablesResult.data ?? []).map((table) => [table.id, table]),
  );

  return reservations.map((reservation) => ({
    ...reservation,
    table: tablesById.get(reservation.table_id ?? "") ?? null,
  }));
}

export async function listReservableTables(
  tenantId: string,
): Promise<DiningTableRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dining_tables")
    .select("*")
    .eq("restaurant_id", tenantId)
    .neq("status", "inactive")
    .order("label", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

export async function getReservation(
  tenantId: string,
  id: string,
): Promise<ReservationRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reservations")
    .select("*")
    .eq("id", id)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

/** Confirms that a table belongs to the same tenant before it is assigned. */
export async function getReservableTable(
  tenantId: string,
  tableId: string,
): Promise<ReservationTable | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dining_tables")
    .select("id,label,seats")
    .eq("id", tableId)
    .eq("restaurant_id", tenantId)
    .neq("status", "inactive")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

/**
 * Looks up a table already attached to a reservation, including one archived
 * since it was booked. Tenant scope still applies; only new assignments are
 * restricted to active tables.
 */
export async function getExistingReservationTable(
  tenantId: string,
  tableId: string,
): Promise<ReservationTable | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dining_tables")
    .select("id,label,seats")
    .eq("id", tableId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
}

/**
 * Narrow the candidate set with an index-friendly `reserved_at < new_end`, then
 * the caller applies the full half-open overlap check. The database exclusion
 * constraint is the final guard against concurrent double bookings.
 */
export async function findOverlappingReservations(
  tenantId: string,
  input: ReservationWrite,
  excludeId?: string,
): Promise<ReservationConflictRow[]> {
  if (!input.tableId) {
    return [];
  }
  const startMs = Date.parse(input.reservedAt);
  const endMs = startMs + input.durationMinutes * 60_000;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error("Invalid reservation interval");
  }

  const supabase = await createClient();
  let query = supabase
    .from("reservations")
    .select("id,table_id,reserved_at,duration_minutes,status")
    .eq("restaurant_id", tenantId)
    .eq("table_id", input.tableId)
    .in("status", [...ACTIVE_RESERVATION_STATUSES])
    .lt("reserved_at", new Date(endMs).toISOString())
    .limit(200);
  if (excludeId) {
    query = query.neq("id", excludeId);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as ReservationConflictRow[];
}

export async function insertReservation(
  tenantId: string,
  input: ReservationWrite,
  createdBy: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("reservations").insert({
    restaurant_id: tenantId,
    table_id: input.tableId,
    customer_name: input.customerName,
    customer_phone: input.customerPhone,
    party_size: input.partySize,
    reserved_at: input.reservedAt,
    duration_minutes: input.durationMinutes,
    status: input.status,
    notes: input.notes,
    created_by: createdBy,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateReservation(
  tenantId: string,
  id: string,
  input: ReservationWrite,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservations")
    .update({
      table_id: input.tableId,
      customer_name: input.customerName,
      customer_phone: input.customerPhone,
      party_size: input.partySize,
      reserved_at: input.reservedAt,
      duration_minutes: input.durationMinutes,
      status: input.status,
      notes: input.notes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("restaurant_id", tenantId);

  if (error) {
    throw new Error(error.message);
  }
}

export async function setReservationStatus(
  tenantId: string,
  id: string,
  status: ReservationStatus,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservations")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("restaurant_id", tenantId);

  if (error) {
    throw new Error(error.message);
  }
}

/** Only called by the action after the archived/ended safety check. */
export async function deleteReservation(
  tenantId: string,
  id: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("reservations")
    .delete()
    .eq("id", id)
    .eq("restaurant_id", tenantId);

  if (error) {
    throw new Error(error.message);
  }
}

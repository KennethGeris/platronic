import "server-only";

import { createClient } from "@/lib/supabase/server";
import type {
  DiningTableRow,
  ReservationRow,
  ReservationStatus,
} from "@/types/database";
import type { ReservationTable, ReservationWithTable, ReservationWrite } from "./types";

/**
 * Reservation reads and writes take an explicit tenant id from the active
 * server session. Every query filters by restaurant_id; RLS is the backstop.
 */

export async function listReservations(
  tenantId: string,
): Promise<ReservationWithTable[]> {
  const supabase = await createClient();
  const [reservationsResult, tablesResult] = await Promise.all([
    supabase
      .from("reservations")
      .select("*")
      .eq("restaurant_id", tenantId)
      .order("reserved_at", { ascending: true })
      .limit(250),
    supabase
      .from("dining_tables")
      .select("id,label,seats")
      .eq("restaurant_id", tenantId),
  ]);

  if (reservationsResult.error) {
    throw new Error(reservationsResult.error.message);
  }
  if (tablesResult.error) {
    throw new Error(tablesResult.error.message);
  }

  const tablesById = new Map(
    (tablesResult.data ?? []).map((table) => [table.id, table]),
  );

  return (reservationsResult.data ?? []).map((reservation) => ({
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
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data;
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

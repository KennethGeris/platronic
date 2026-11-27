import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { DiningTableRow, TableStatus } from "@/types/database";
import type { TableInput } from "./schemas";

/**
 * Table reads/writes take an explicit tenant id from the server-side active
 * session, never from a client form. RLS is the backstop: only owners and
 * managers can insert or update rows.
 */

export async function listTables(tenantId: string): Promise<DiningTableRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dining_tables")
    .select("*")
    .eq("restaurant_id", tenantId)
    .order("label", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }
  return data ?? [];
}

export async function tableBelongsToTenant(
  tenantId: string,
  tableId: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("dining_tables")
    .select("id")
    .eq("id", tableId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  return !error && Boolean(data);
}

export async function insertTable(
  tenantId: string,
  input: TableInput & { qrToken: string },
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("dining_tables").insert({
    restaurant_id: tenantId,
    label: input.label,
    seats: input.seats,
    status: input.status,
    qr_token: input.qrToken,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateTable(
  tenantId: string,
  id: string,
  input: TableInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("dining_tables")
    .update({
      label: input.label,
      seats: input.seats,
      status: input.status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Tables with order history are archived (status `inactive`), never deleted.
 * Keeping the row preserves order and reservation foreign keys.
 */
export async function setTableStatus(
  tenantId: string,
  id: string,
  status: TableStatus,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("dining_tables")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function setTableQrToken(
  tenantId: string,
  id: string,
  qrToken: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("dining_tables")
    .update({ qr_token: qrToken, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { CustomerRow, LoyaltyTransactionRow } from "@/types/database";
import { calculatePointsBalance } from "./schemas";
import type { CustomerInput } from "./schemas";
import type { CustomerView, LoyaltyTransactionView } from "./types";

/**
 * Customer reads and writes take an explicit tenant id from the server-side
 * active session, never from a client form. RLS is the backstop.
 */

type CustomerRecord = CustomerRow;
type TransactionRecord = LoyaltyTransactionRow;

function toCustomerView(row: CustomerRecord): CustomerView {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    loyaltyPoints: row.loyalty_points,
    createdAt: row.created_at,
  };
}

function toTransactionView(row: TransactionRecord): LoyaltyTransactionView {
  return {
    id: row.id,
    customerId: row.customer_id,
    pointsDelta: row.points_delta,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

export async function listCustomers(tenantId: string): Promise<CustomerView[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("restaurant_id", tenantId)
    .order("name", { ascending: true });

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => toCustomerView(row as CustomerRecord));
}

export async function getCustomerById(
  tenantId: string,
  customerId: string,
): Promise<CustomerView | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  return data ? toCustomerView(data as CustomerRecord) : null;
}

export async function listRecentLoyaltyTransactions(
  tenantId: string,
  limit = 50,
): Promise<LoyaltyTransactionView[]> {
  const supabase = await createClient();
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const { data, error } = await supabase
    .from("loyalty_transactions")
    .select("*")
    .eq("restaurant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []).map((row) => toTransactionView(row as TransactionRecord));
}

export async function insertCustomer(
  tenantId: string,
  input: CustomerInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("customers").insert({
    restaurant_id: tenantId,
    name: input.name,
    email: input.email,
    phone: input.phone,
    notes: input.notes,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateCustomer(
  tenantId: string,
  customerId: string,
  input: CustomerInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("customers")
    .update({
      name: input.name,
      email: input.email,
      phone: input.phone,
      notes: input.notes,
      updated_at: new Date().toISOString(),
    })
    .eq("id", customerId)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

/**
 * Updates the balance and writes the audit row together. PostgREST cannot span
 * both statements in one transaction; the conditional balance predicate blocks
 * stale updates, and an audit insert failure triggers a best-effort rollback.
 */
export async function adjustCustomerPoints(
  tenantId: string,
  customerId: string,
  delta: number,
  reason: string,
  allowNegativeBalance = false,
): Promise<void> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("customers")
    .select("loyalty_points")
    .eq("id", customerId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Customer not found");
  }

  const currentPoints = data.loyalty_points;
  const nextPoints = calculatePointsBalance(currentPoints, delta);
  if (nextPoints === null || (nextPoints < 0 && !allowNegativeBalance)) {
    throw new Error("Invalid points adjustment");
  }

  const { data: updated, error: updateError } = await supabase
    .from("customers")
    .update({
      loyalty_points: nextPoints,
      updated_at: new Date().toISOString(),
    })
    .eq("id", customerId)
    .eq("restaurant_id", tenantId)
    .eq("loyalty_points", currentPoints)
    .select("id");

  if (updateError) {
    throw new Error(updateError.message);
  }
  if (!updated || updated.length === 0) {
    throw new Error("Customer balance changed; please try again");
  }

  const { error: transactionError } = await supabase
    .from("loyalty_transactions")
    .insert({
      restaurant_id: tenantId,
      customer_id: customerId,
      points_delta: delta,
      reason,
    });

  if (transactionError) {
    await supabase
      .from("customers")
      .update({
        loyalty_points: currentPoints,
        updated_at: new Date().toISOString(),
      })
      .eq("id", customerId)
      .eq("restaurant_id", tenantId)
      .eq("loyalty_points", nextPoints);
    throw new Error(transactionError.message);
  }
}

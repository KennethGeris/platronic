import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { CustomerRow, LoyaltyTransactionRow } from "@/types/database";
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

type LoyaltyRpcClient = {
  rpc(
    fn: "adjust_customer_loyalty",
    args: {
      p_customer_id: string;
      p_restaurant_id: string;
      p_points_delta: number;
      p_reason: string;
      p_allow_negative: boolean;
    },
  ): Promise<{ data: number | null; error: { message: string } | null }>;
};

/**
 * The balance update and its audit row happen in one Postgres transaction via
 * `adjust_customer_loyalty`. Direct PostgREST updates to loyalty_points are
 * blocked by a trigger, so there is no longer a window for an unaudited change.
 */
export async function adjustCustomerPoints(
  tenantId: string,
  customerId: string,
  delta: number,
  reason: string,
  allowNegativeBalance = false,
): Promise<void> {
  const supabase = await createClient() as unknown as LoyaltyRpcClient;
  const { error } = await supabase.rpc("adjust_customer_loyalty", {
    p_customer_id: customerId,
    p_restaurant_id: tenantId,
    p_points_delta: delta,
    p_reason: reason,
    p_allow_negative: allowNegativeBalance,
  });
  if (error) {
    throw new Error(error.message);
  }
}

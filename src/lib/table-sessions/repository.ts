import "server-only";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  BillSplitItemRow,
  BillSplitRow,
  OrderItemRow,
  OrderRow,
  PaymentRow,
  TableSessionRow,
} from "@/types/database";
import type {
  CloseSessionInput,
  MergeSessionInput,
  OpenSessionInput,
  TransferSessionInput,
} from "./schemas";
import type { SessionDetail, SessionRpcResult } from "./types";

type RpcClient = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { message: string } | null }>;
};

/**
 * A tender recorded from the Orders screen may only carry `order_id` (the
 * legacy four-argument RPC). Session RPCs tag `table_session_id` directly.
 * Accept either so the bill cannot undercount a paid order.
 */
export function paymentBelongsToSession(
  payment: Pick<PaymentRow, "order_id" | "table_session_id">,
  sessionId: string,
  sessionOrderIds: ReadonlySet<string>,
): boolean {
  return (
    payment.table_session_id === sessionId ||
    sessionOrderIds.has(payment.order_id)
  );
}

const sessionResultSchema = z
  .object({
    ok: z.boolean(),
    error: z.string().optional(),
    sessionId: z.string().uuid().optional(),
    id: z.string().uuid().optional(),
    replayed: z.boolean().optional(),
    status: z.string().optional(),
  })
  .passthrough();

async function rpcClient(): Promise<RpcClient> {
  const client = await createClient();
  return client as unknown as RpcClient;
}

function normalizeResult(data: unknown): SessionRpcResult {
  const parsed = sessionResultSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, error: "generic" };
  }
  return {
    ok: parsed.data.ok,
    error: parsed.data.error,
    sessionId: parsed.data.sessionId ?? parsed.data.id,
    replayed: parsed.data.replayed,
    status: parsed.data.status,
  };
}

export async function openTableSession(
  input: OpenSessionInput,
): Promise<SessionRpcResult> {
  const client = await rpcClient();
  const { data, error } = await client.rpc("open_table_session", {
    p_session_id: input.sessionId,
    p_table_id: input.tableId,
    p_party_size: input.partySize,
    p_customer_id: input.customerId ?? null,
    p_reservation_id: input.reservationId ?? null,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return normalizeResult(data);
}

export async function closeTableSession(
  input: CloseSessionInput,
): Promise<SessionRpcResult> {
  const client = await rpcClient();
  const { data, error } = await client.rpc("close_table_session", {
    p_session_id: input.sessionId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return normalizeResult(data);
}

export async function transferTableSession(
  input: TransferSessionInput,
): Promise<SessionRpcResult> {
  const client = await rpcClient();
  const { data, error } = await client.rpc("transfer_table_session", {
    p_session_id: input.sessionId,
    p_to_table_id: input.toTableId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return normalizeResult(data);
}

export async function mergeTableSession(
  input: MergeSessionInput,
): Promise<SessionRpcResult> {
  const client = await rpcClient();
  const { data, error } = await client.rpc("merge_table_session", {
    p_session_id: input.sessionId,
    p_target_session_id: input.targetSessionId,
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return normalizeResult(data);
}

export async function getSessionDetail(
  tenantId: string,
  sessionId: string,
): Promise<SessionDetail | null> {
  const supabase = await createClient();
  const { data: session, error } = await supabase
    .from("table_sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("restaurant_id", tenantId)
    .maybeSingle();
  // Supabase reports query failures as `{ data: null, error }`. Collapsing an
  // error into "not found" (or into an empty array below) makes bills render
  // zero balances and can allow duplicate tenders during a partial outage.
  if (error) {
    throw new Error(error.message);
  }
  if (!session) {
    return null;
  }

  const [ordersResult, itemsResult, paymentsResult, splitsResult, splitItemsResult] =
    await Promise.all([
      supabase
        .from("orders")
        .select("*")
        .eq("restaurant_id", tenantId)
        .eq("table_session_id", sessionId)
        .neq("status", "cancelled")
        .order("created_at", { ascending: true }),
      supabase
        .from("order_items")
        .select("*")
        .eq("restaurant_id", tenantId)
        .order("created_at", { ascending: true })
        .limit(500),
      supabase
        .from("payments")
        .select("*")
        .eq("restaurant_id", tenantId)
        .eq("status", "completed")
        .order("created_at", { ascending: true }),
      supabase
        .from("bill_splits")
        .select("*")
        .eq("restaurant_id", tenantId)
        .eq("table_session_id", sessionId)
        .order("created_at", { ascending: true }),
      supabase
        .from("bill_split_items")
        .select("*")
        .eq("restaurant_id", tenantId)
        .order("created_at", { ascending: true })
        .limit(500),
    ]);

  const queryErrors = [
    ordersResult.error,
    itemsResult.error,
    paymentsResult.error,
    splitsResult.error,
    splitItemsResult.error,
  ].filter((queryError): queryError is NonNullable<typeof queryError> =>
    Boolean(queryError),
  );
  if (queryErrors.length > 0) {
    throw new Error(queryErrors.map((queryError) => queryError.message).join("; "));
  }

  const orders = (ordersResult.data ?? []) as OrderRow[];
  const allItems = (itemsResult.data ?? []) as OrderItemRow[];
  const sessionOrderIds = new Set(orders.map((order) => order.id));
  const splitIds = new Set(
    (splitsResult.data ?? []).map((split) => (split as BillSplitRow).id),
  );

  return {
    session: session as TableSessionRow,
    orders: orders.map((order) => ({
      ...order,
      items: allItems.filter((item) => item.order_id === order.id),
    })),
    payments: ((paymentsResult.data ?? []) as PaymentRow[]).filter((payment) =>
      paymentBelongsToSession(payment, sessionId, sessionOrderIds),
    ),
    splits: (splitsResult.data ?? []) as BillSplitRow[],
    splitItems: ((splitItemsResult.data ?? []) as BillSplitItemRow[]).filter(
      (item) => splitIds.has(item.bill_split_id),
    ),
  };
}

/**
 * Linking an order to a session is a trusted write: migration 0008 revoked
 * direct order updates from clients, so this goes through the service role
 * after the action has checked the tenant and role.
 */
export async function linkOrderToSession(
  tenantId: string,
  orderId: string,
  sessionId: string,
): Promise<boolean> {
  const admin = createAdminClient();
  const [order, session] = await Promise.all([
    admin
      .from("orders")
      .select("id,table_id,table_session_id")
      .eq("id", orderId)
      .eq("restaurant_id", tenantId)
      .maybeSingle(),
    admin
      .from("table_sessions")
      .select("id,table_id,status")
      .eq("id", sessionId)
      .eq("restaurant_id", tenantId)
      .eq("status", "open")
      .maybeSingle(),
  ]);
  if (order.error || session.error || !order.data || !session.data) {
    return false;
  }
  if (order.data.table_session_id && order.data.table_session_id !== sessionId) {
    return false;
  }
  // Never silently move an order from another table into this session.
  if (
    order.data.table_id &&
    order.data.table_id !== session.data.table_id
  ) {
    return false;
  }

  const update: { table_session_id: string; table_id?: string; updated_at: string } = {
    table_session_id: sessionId,
    updated_at: new Date().toISOString(),
  };
  if (!order.data.table_id) {
    update.table_id = session.data.table_id;
  }

  let updateQuery = admin
    .from("orders")
    .update(update)
    .eq("id", orderId)
    .eq("restaurant_id", tenantId);
  updateQuery = order.data.table_session_id
    ? updateQuery.eq("table_session_id", order.data.table_session_id)
    : updateQuery.is("table_session_id", null);

  const { error } = await updateQuery;
  return !error;
}

export type OpenSessionLinkResult = "linked" | "noSession" | "error";

/**
 * A dine-in order created by an offline replay can arrive after the table was
 * seated. Link it before the idempotency marker is written so a close cannot
 * settle a session while the ticket is still unassigned to it.
 */
export async function linkOrderToOpenTableSession(
  tenantId: string,
  tableId: string,
  orderId: string,
): Promise<OpenSessionLinkResult> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("table_sessions")
    .select("id")
    .eq("restaurant_id", tenantId)
    .eq("table_id", tableId)
    .eq("status", "open")
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    return "error";
  }
  if (!data?.id) {
    return "noSession";
  }
  const linked = await linkOrderToSession(tenantId, orderId, data.id);
  return linked ? "linked" : "error";
}

/**
 * Adopt orders that were already assigned to a table before the table was
 * seated. The session RPC derives the tenant from the actor; this service-role
 * write re-checks the tenant, table, and open session before updating rows.
 */
export async function linkOrdersToSession(
  tenantId: string,
  tableId: string,
  sessionId: string,
): Promise<number> {
  const admin = createAdminClient();
  const now = new Date().toISOString();

  const { data: session } = await admin
    .from("table_sessions")
    .select("id,table_id")
    .eq("id", sessionId)
    .eq("restaurant_id", tenantId)
    .eq("status", "open")
    .maybeSingle();
  if (!session || session.table_id !== tableId) {
    return 0;
  }

  // Only orders created during the current visit should be adopted. The
  // latest closed session for this table is the start of that visit.
  const { data: lastClosed } = await admin
    .from("table_sessions")
    .select("closed_at")
    .eq("restaurant_id", tenantId)
    .eq("table_id", tableId)
    .eq("status", "closed")
    .order("closed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let candidateQuery = admin
    .from("orders")
    .select("id")
    .eq("restaurant_id", tenantId)
    .eq("table_id", tableId)
    .is("table_session_id", null)
    .neq("status", "paid")
    .neq("status", "cancelled");
  if (lastClosed?.closed_at) {
    candidateQuery = candidateQuery.gte("created_at", lastClosed.closed_at);
  }

  const { data: candidates, error: candidateError } = await candidateQuery;
  if (candidateError || !candidates || candidates.length === 0) {
    return 0;
  }
  const ids = candidates.map((candidate) => candidate.id);

  const { error: updateError } = await admin
    .from("orders")
    .update({
      table_session_id: sessionId,
      updated_at: now,
    })
    .in("id", ids)
    .eq("restaurant_id", tenantId)
    .eq("table_id", tableId)
    .is("table_session_id", null)
    .neq("status", "paid")
    .neq("status", "cancelled");
  if (updateError) {
    throw new Error(updateError.message);
  }
  return ids.length;
}

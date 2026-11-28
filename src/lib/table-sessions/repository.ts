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
  if (error || !session) {
    return null;
  }

  const [ordersResult, itemsResult, paymentsResult, splitsResult, splitItemsResult] =
    await Promise.all([
      supabase
        .from("orders")
        .select("*")
        .eq("restaurant_id", tenantId)
        .eq("table_session_id", sessionId)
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

  const orders = (ordersResult.data ?? []) as OrderRow[];
  const allItems = (itemsResult.data ?? []) as OrderItemRow[];
  const splitIds = new Set(
    (splitsResult.data ?? []).map((split) => (split as BillSplitRow).id),
  );

  return {
    session: session as TableSessionRow,
    orders: orders.map((order) => ({
      ...order,
      items: allItems.filter((item) => item.order_id === order.id),
    })),
    payments: ((paymentsResult.data ?? []) as PaymentRow[]).filter(
      (payment) => payment.table_session_id === sessionId,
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

  const { error } = await admin
    .from("orders")
    .update({
      table_session_id: sessionId,
      table_id: session.data.table_id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("restaurant_id", tenantId);
  return !error;
}

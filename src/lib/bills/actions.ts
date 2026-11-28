"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth/dal";
import { canEditBillSplits, canRecordPayments } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { parseAmountToCents } from "@/lib/money";
import { billIsSettled, billSplitSchema } from "@/lib/bills/split";
import { getBillDetail } from "@/lib/bills/repository";
import { createClient } from "@/lib/supabase/server";
import type { BillFormState } from "./types";

type BillRpcClient = {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): Promise<{ data: unknown; error: { message: string } | null }>;
};

const resultSchema = z
  .object({
    ok: z.boolean(),
    error: z.string().optional(),
  })
  .passthrough();

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function mapResult(data: unknown, error: { message: string } | null): BillFormState {
  if (error) {
    return { error: "generic" };
  }
  const parsed = resultSchema.safeParse(data);
  if (!parsed.success || !parsed.data.ok) {
    return { error: "invalidInput" };
  }
  return { success: true };
}

function revalidateBillPaths(): void {
  revalidatePath("/floor");
  revalidatePath("/orders");
  revalidatePath("/dashboard");
}

export async function saveBillSplitsAction(
  _previous: BillFormState,
  formData: FormData,
): Promise<BillFormState> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "floor") ||
    !canEditBillSplits(session.role)
  ) {
    return { error: "forbidden" };
  }

  const sessionId = z.string().uuid().safeParse(text(formData, "sessionId"));
  const parsed = billSplitSchema.safeParse({
    mode: text(formData, "mode"),
    splitCount: Number(text(formData, "splitCount")),
    assignments: parseJson(formData.get("assignments")) ?? [],
  });
  if (!sessionId.success || !parsed.success) {
    return { error: "invalidInput" };
  }
  const bill = await getBillDetail(session.restaurant.id, sessionId.data);
  if (!bill) {
    return { error: "invalidInput" };
  }
  if (billIsSettled(bill.balanceCents)) {
    return { error: "alreadyPaid" };
  }

  const supabase = await createClient();
  const { data, error } = await (supabase as unknown as BillRpcClient).rpc(
    "recalculate_bill_splits",
    {
      p_session_id: sessionId.data,
      p_mode: parsed.data.mode,
      p_split_count: parsed.data.splitCount,
      p_assignments: parsed.data.assignments ?? [],
    },
  );

  const state = mapResult(data, error);
  if (state.success) {
    revalidateBillPaths();
  }
  return state;
}

export async function recordSessionPaymentAction(
  _previous: BillFormState,
  formData: FormData,
): Promise<BillFormState> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "floor") ||
    !canRecordPayments(session.role)
  ) {
    return { error: "forbidden" };
  }

  const orderId = z.string().uuid().safeParse(text(formData, "orderId"));
  const sessionId = z.string().uuid().safeParse(text(formData, "sessionId"));
  const splitId = text(formData, "splitId");
  const amountCents = parseAmountToCents(text(formData, "amount"));
  const method = text(formData, "method") || "cash";
  const paymentId = text(formData, "paymentId") || randomUUID();

  if (
    !orderId.success ||
    !sessionId.success ||
    amountCents === null ||
    amountCents <= 0 ||
    (splitId && !z.string().uuid().safeParse(splitId).success)
  ) {
    return { error: "invalidInput" };
  }

  const enabled = session.restaurant.payment_methods_enabled ?? [
    "cash",
    "interac",
  ];
  if (!enabled.includes(method as "cash" | "interac")) {
    return { error: "invalidInput" };
  }

  const bill = await getBillDetail(session.restaurant.id, sessionId.data);
  if (!bill || !bill.orders.some((order) => order.id === orderId.data)) {
    return { error: "invalidInput" };
  }
  if (billIsSettled(bill.balanceCents)) {
    return { error: "alreadyPaid" };
  }

  const supabase = await createClient();
  const { data, error } = await (supabase as unknown as BillRpcClient).rpc(
    "record_cash_payment_with_session",
    {
      p_order_id: orderId.data,
      p_payment_id: paymentId,
      p_amount_cents: amountCents,
      p_method: method,
      p_table_session_id: sessionId.data,
      p_bill_split_id: splitId || null,
    },
  );

  const state = mapResult(data, error);
  if (state.success) {
    revalidateBillPaths();
  }
  return state;
}

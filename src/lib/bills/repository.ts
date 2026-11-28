import "server-only";

import { getSessionDetail } from "@/lib/table-sessions/repository";
import { billableOrders } from "@/lib/bills/eligibility";
import { billBalanceCents } from "@/lib/bills/split";
import type { BillDetail } from "./types";

export async function getBillDetail(
  tenantId: string,
  sessionId: string,
): Promise<BillDetail | null> {
  const detail = await getSessionDetail(tenantId, sessionId);
  if (!detail) {
    return null;
  }

  const orders = billableOrders(detail.orders);
  const totalCents = orders.reduce(
    (sum, order) => sum + order.total_cents,
    0,
  );
  const paidCents = detail.payments.reduce(
    (sum, payment) => sum + payment.amount_cents,
    0,
  );

  return {
    sessionId,
    totalCents,
    paidCents,
    balanceCents: billBalanceCents(totalCents, paidCents),
    orders,
    payments: detail.payments,
    splits: detail.splits,
    splitItems: detail.splitItems,
  };
}

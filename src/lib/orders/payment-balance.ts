import type { PaymentRow } from "@/types/database";

export type OrderPaymentInput = Pick<
  PaymentRow,
  "order_id" | "amount_cents" | "status"
>;

/** Mirrors the completed-tender sum enforced by `record_cash_payment`. */
export function paidCentsByOrder(
  payments: readonly OrderPaymentInput[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const payment of payments) {
    if (payment.status !== "completed") {
      continue;
    }
    totals.set(
      payment.order_id,
      (totals.get(payment.order_id) ?? 0) + payment.amount_cents,
    );
  }
  return totals;
}

/** Never let a stale or overpaid tender produce a negative form amount. */
export function outstandingCents(
  totalCents: number,
  paidCents: number,
): number {
  return Math.max(totalCents - Math.max(paidCents, 0), 0);
}

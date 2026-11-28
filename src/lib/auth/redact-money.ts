import type { FloorSnapshot } from "@/lib/floor-plans/types";
import type { SessionDetail } from "@/lib/table-sessions/types";

/**
 * Money is a staff-only surface. Roles without `canViewBillTotals` still need
 * table state, order status, item names, and split assignment controls, but
 * must not receive payable amounts in the server payload.
 */
export function redactFloorSnapshotAmounts(
  snapshot: FloorSnapshot,
): FloorSnapshot {
  return {
    ...snapshot,
    orders: snapshot.orders.map((order) => ({
      ...order,
      subtotal_cents: 0,
      tax_cents: 0,
      tip_cents: 0,
      total_cents: 0,
    })),
    payments: snapshot.payments.map((payment) => ({
      ...payment,
      amount_cents: 0,
    })),
  };
}

export function redactSessionDetailAmounts(
  detail: SessionDetail | null,
): SessionDetail | null {
  if (!detail) {
    return null;
  }

  return {
    ...detail,
    orders: detail.orders.map((order) => ({
      ...order,
      subtotal_cents: 0,
      tax_cents: 0,
      tip_cents: 0,
      total_cents: 0,
      items: order.items.map((item) => ({
        ...item,
        unit_price_cents: 0,
        line_total_cents: 0,
      })),
    })),
    payments: detail.payments.map((payment) => ({
      ...payment,
      amount_cents: 0,
    })),
    splits: detail.splits.map((split) => ({
      ...split,
      amount_cents: 0,
    })),
    splitItems: detail.splitItems.map((item) => ({
      ...item,
      amount_cents: 0,
    })),
  };
}

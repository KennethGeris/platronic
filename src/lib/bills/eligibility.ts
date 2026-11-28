import type { OrderStatus } from "@/types/database";

/** Cancelled tickets are voided and must not contribute to a table bill. */
export function isBillableOrderStatus(status: OrderStatus): boolean {
  return status !== "cancelled";
}

export function billableOrders<T extends { status: OrderStatus }>(
  orders: readonly T[],
): T[] {
  return orders.filter((order) => isBillableOrderStatus(order.status));
}

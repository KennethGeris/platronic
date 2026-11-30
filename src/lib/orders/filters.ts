import type { OrderStatus } from "@/types/database";

/** Server-driven list views for the staff orders screen. */
export const ORDER_LIST_VIEWS = [
  "active",
  "paid",
  "cancelled",
  "draft",
  "all",
] as const;

export type OrderListView = (typeof ORDER_LIST_VIEWS)[number];

/** Matches the dashboard's definition of an open order. */
export const ACTIVE_ORDER_STATUSES = [
  "placed",
  "preparing",
  "ready",
  "served",
] as const satisfies readonly OrderStatus[];

export function parseOrderListView(value: unknown): OrderListView {
  const raw = Array.isArray(value) ? value[0] : value;
  return ORDER_LIST_VIEWS.find((view) => view === raw) ?? "active";
}

/** `null` means every status is included. */
export function statusesForOrderView(
  view: OrderListView,
): OrderStatus[] | null {
  switch (view) {
    case "active":
      return [...ACTIVE_ORDER_STATUSES];
    case "paid":
      return ["paid"];
    case "cancelled":
      return ["cancelled"];
    case "draft":
      return ["draft"];
    case "all":
      return null;
  }
}

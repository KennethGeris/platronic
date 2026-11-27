import { canManageRestaurant, canRecordPayments, canTakeOrders } from "@/lib/auth/roles";
import type { MemberRole, OrderStatus } from "@/types/database";

const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  draft: ["placed", "cancelled"],
  placed: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["served", "cancelled"],
  served: ["paid", "cancelled"],
  paid: [],
  cancelled: [],
};

export function canTransitionOrder(
  role: MemberRole,
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (!NEXT_STATUSES[from].includes(to)) {
    return false;
  }
  if (to === "cancelled") {
    return canManageRestaurant(role);
  }
  if (to === "paid") {
    return canRecordPayments(role);
  }
  if (to === "preparing" || to === "ready") {
    return canTakeOrders(role) || role === "kitchen";
  }
  return canTakeOrders(role);
}

export function nextOrderStatuses(
  role: MemberRole,
  from: OrderStatus,
): OrderStatus[] {
  return NEXT_STATUSES[from].filter((status) => canTransitionOrder(role, from, status));
}

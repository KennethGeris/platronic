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

const MANAGERS: readonly MemberRole[] = ["owner", "manager"];
const STATION_ROLES: readonly MemberRole[] = ["owner", "manager", "kitchen"];
const SERVING_ROLES: readonly MemberRole[] = ["owner", "manager", "server"];
const PAYMENT_ROLES: readonly MemberRole[] = ["owner", "manager", "cashier"];

/**
 * Keep this matrix identical to migration 0008's `update_order_status` RPC.
 * Client checks only hide buttons; the RPC is the authorization boundary.
 */
export function canTransitionOrder(
  role: MemberRole,
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (to === "cancelled") {
    return from !== "paid" && from !== "cancelled" && MANAGERS.includes(role);
  }
  if (!NEXT_STATUSES[from].includes(to)) {
    return false;
  }

  switch (to) {
    case "placed":
      return [...MANAGERS, "server"].includes(role);
    case "preparing":
    case "ready":
      return STATION_ROLES.includes(role);
    case "served":
      return SERVING_ROLES.includes(role);
    case "paid":
      return PAYMENT_ROLES.includes(role);
    default:
      return false;
  }
}

export function nextOrderStatuses(
  role: MemberRole,
  from: OrderStatus,
): OrderStatus[] {
  return NEXT_STATUSES[from].filter((status) => canTransitionOrder(role, from, status));
}

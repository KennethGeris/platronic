import { z } from "zod";
import { canTransitionOrder } from "@/lib/orders/permissions";
import type { MemberRole, OrderStatus } from "@/types/database";
import {
  ACTIVE_KITCHEN_STATUSES,
  KITCHEN_TARGET_STATUSES,
  type ActiveKitchenStatus,
  type KitchenTargetStatus,
} from "./types";

export const kitchenTransitionSchema = z.object({
  orderId: z.string().uuid(),
  status: z.enum(KITCHEN_TARGET_STATUSES),
});

export type KitchenTransitionInput = z.infer<typeof kitchenTransitionSchema>;

/** Roles that may advance a ticket through the kitchen stations. */
const STATION_ROLES: readonly MemberRole[] = ["owner", "manager", "kitchen"];

/**
 * Serving is a front-of-house act. Kitchen staff must hand the ticket back;
 * cashiers keep their existing serving path in the orders UI instead.
 */
const SERVING_ROLES: readonly MemberRole[] = ["owner", "manager", "server"];

const activeStatuses: readonly OrderStatus[] = ACTIVE_KITCHEN_STATUSES;

/**
 * Compose the existing authoritative order permission check with the tighter
 * kitchen-board rules. This never widens what an existing role may do.
 */
export function canKitchenTransition(
  role: MemberRole,
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (!canTransitionOrder(role, from, to)) {
    return false;
  }

  if (to === "served") {
    return from === "ready" && SERVING_ROLES.includes(role);
  }

  return (
    STATION_ROLES.includes(role) &&
    ((from === "placed" && to === "preparing") ||
      (from === "preparing" && to === "ready"))
  );
}

export function nextKitchenStatuses(
  role: MemberRole,
  from: OrderStatus,
): KitchenTargetStatus[] {
  return KITCHEN_TARGET_STATUSES.filter((to) =>
    canKitchenTransition(role, from, to),
  );
}

export function isActiveKitchenStatus(
  status: OrderStatus,
): status is ActiveKitchenStatus {
  return activeStatuses.includes(status);
}

/**
 * Active tickets, newest first. Input is never mutated so the caller's data
 * stays intact while realtime refreshes replace it.
 */
export function filterActiveKitchenOrders<
  T extends { id: string; status: OrderStatus; created_at: string },
>(orders: readonly T[]): T[] {
  return orders
    .filter((order) => activeStatuses.includes(order.status))
    .slice()
    .sort((a, b) => {
      const byTime = Date.parse(b.created_at) - Date.parse(a.created_at);
      return byTime === 0 ? b.id.localeCompare(a.id) : byTime;
    });
}

/** Compact, locale-neutral ticket age such as `45s`, `12m`, `1h 05m`, `2d 03h`. */
export function formatElapsedTime(
  createdAt: string,
  now: number = Date.now(),
): string {
  const startedAt = Date.parse(createdAt);
  if (!Number.isFinite(startedAt)) {
    return "—";
  }

  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  }

  const days = Math.floor(hours / 24);
  return `${days}d ${String(hours % 24).padStart(2, "0")}h`;
}

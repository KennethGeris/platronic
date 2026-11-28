/** Tables the live floor subscribes to for tenant-scoped changes. */
export const LIVE_FLOOR_REALTIME_TABLES = [
  "dining_tables",
  "table_sessions",
  "orders",
  "payments",
  "reservations",
  "bill_splits",
] as const;

export type LiveFloorRealtimeTable =
  (typeof LIVE_FLOOR_REALTIME_TABLES)[number];

/**
 * The bill panel is fetched separately from the floor snapshot. These writes
 * must invalidate that detail so an already-open panel does not stay stale.
 */
export function invalidatesBillDetail(table: string): boolean {
  return (
    table === "orders" ||
    table === "payments" ||
    table === "bill_splits"
  );
}

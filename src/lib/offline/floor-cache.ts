"use client";

import type { FloorSnapshot } from "@/lib/floor-plans/types";
import { getOfflineDb, type FloorSnapshot as CachedFloorSnapshot } from "./db";

/**
 * Read-only floor cache. A stale layout is safe to show: every write is
 * re-validated by the server against the live restaurant and table rows.
 */
export async function readFloorSnapshot(
  restaurantId: string,
): Promise<FloorSnapshot | null> {
  const cached = await getOfflineDb().floorSnapshots.get(restaurantId);
  if (!cached) {
    return null;
  }

  return {
    ready: true,
    plan: cached.floorPlan ?? null,
    sections: cached.sections ?? [],
    tables: cached.tables,
    sessions: cached.sessions ?? [],
    reservations: cached.reservations ?? [],
    orders: cached.orders ?? [],
    payments: cached.payments ?? [],
  };
}

export async function saveFloorSnapshot(
  restaurantId: string,
  snapshot: FloorSnapshot,
): Promise<void> {
  const cached: CachedFloorSnapshot = {
    restaurantId,
    tables: snapshot.tables,
    floorPlan: snapshot.plan,
    sections: snapshot.sections,
    sessions: snapshot.sessions,
    reservations: snapshot.reservations,
    orders: snapshot.orders,
    payments: snapshot.payments,
    cachedAt: new Date().toISOString(),
  };
  await getOfflineDb().floorSnapshots.put(cached);
}

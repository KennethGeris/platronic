"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchMenuSnapshotAction } from "@/lib/orders/actions";
import type { PublicMenuModifier } from "@/lib/orders/types";
import type { MenuCategoryRow, MenuItemRow } from "@/types/database";
import { getOfflineDb, type MenuSnapshot } from "./db";
import { publishQueueEntries, setQueueState } from "./queue-events";

export type MenuSnapshotData = {
  categories: MenuCategoryRow[];
  items: MenuItemRow[];
  modifiers: PublicMenuModifier[];
  cachedAt: string;
};

export async function readMenuSnapshot(
  restaurantId: string,
): Promise<MenuSnapshot | null> {
  return (await getOfflineDb().menuSnapshots.get(restaurantId)) ?? null;
}

export async function readLatestMenuRestaurantId(): Promise<string | null> {
  const latest = await getOfflineDb().menuSnapshots.orderBy("cachedAt").last();
  return latest?.restaurantId ?? null;
}

export async function saveMenuSnapshot(
  restaurantId: string,
  data: {
    categories: MenuCategoryRow[];
    items: MenuItemRow[];
    modifiers: PublicMenuModifier[];
  },
): Promise<MenuSnapshot> {
  const snapshot: MenuSnapshot = {
    restaurantId,
    categories: data.categories,
    items: data.items,
    modifiers: data.modifiers,
    cachedAt: new Date().toISOString(),
  };
  await getOfflineDb().menuSnapshots.put(snapshot);
  return snapshot;
}

/**
 * Removes per-user snapshots before another staff member signs in. The outbox
 * is deliberately preserved when it still holds writes: queued tickets belong
 * to the current staff member and must not be discarded or replayed under a
 * different account. Returns the pending count so callers can block sign-out.
 */
export async function clearOfflineData(): Promise<number> {
  const db = getOfflineDb();
  const pending = await db.outbox.count();
  if (pending > 0) {
    return pending;
  }
  await Promise.all([db.menuSnapshots.clear(), db.floorSnapshots.clear()]);
  publishQueueEntries([]);
  setQueueState({ lastError: null, syncing: false });
  return 0;
}

/**
 * TanStack Query owns freshness; Dexie only supplies an offline fallback.
 * Prices and availability are always re-read by the Server Action at submit
 * time, so a stale snapshot can never change what is charged.
 */
export function useMenuSnapshot(restaurantId: string | null) {
  return useQuery<MenuSnapshotData>({
    queryKey: ["offline-menu", restaurantId],
    enabled: Boolean(restaurantId),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const tenantId = restaurantId as string;
      const cached = await readMenuSnapshot(tenantId);

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (cached) {
          return cached;
        }
        throw new Error("offline menu snapshot unavailable");
      }

      try {
        const fresh = await fetchMenuSnapshotAction(tenantId);
        return await saveMenuSnapshot(tenantId, fresh);
      } catch (error) {
        if (cached) {
          return cached;
        }
        throw error;
      }
    },
  });
}

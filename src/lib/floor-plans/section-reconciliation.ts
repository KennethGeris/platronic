import type { SectionWrite } from "./types";

export type ExistingFloorSection = {
  id: string;
  sort_order?: number | null;
};

export type ReconciledFloorSection = {
  id: string;
  restaurant_id: string;
  floor_plan_id: string;
  name: string;
  color: string;
  sort_order: number;
};

/**
 * Reuse section rows instead of deleting the whole set before writing. The
 * editor does not send section ids yet, so matching by the ordered position
 * keeps table assignments intact when a later write fails.
 */
export function reconcileFloorSections(
  existing: readonly ExistingFloorSection[],
  desired: readonly SectionWrite[],
  context: {
    restaurantId: string;
    floorPlanId: string;
    newId: () => string;
  },
): {
  rows: ReconciledFloorSection[];
  obsoleteIds: string[];
} {
  const existingIds = [...existing].map((section) => section.id);
  const usedIds = new Set<string>();
  const rows = desired.map((section, index) => {
    let id = existingIds[index] ?? context.newId();
    while (usedIds.has(id)) {
      id = context.newId();
    }
    usedIds.add(id);

    return {
      id,
      restaurant_id: context.restaurantId,
      floor_plan_id: context.floorPlanId,
      name: section.name,
      color: section.color,
      sort_order: section.sortOrder,
    };
  });

  return {
    rows,
    obsoleteIds: existingIds.filter((id) => !usedIds.has(id)),
  };
}

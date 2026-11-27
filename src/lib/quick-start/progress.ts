export const QUICK_START_STEP_IDS = [
  "restaurant",
  "menu",
  "table",
  "qr",
  "testOrder",
] as const;

export type QuickStartStepId = (typeof QUICK_START_STEP_IDS)[number];

export type QuickStartProgress = {
  steps: Record<QuickStartStepId, boolean>;
  completed: number;
  total: number;
  percent: number;
  next: QuickStartStepId | null;
};

/**
 * Quick-start completion is derived from real tenant data. There is no
 * separate onboarding flag that could drift away from the actual restaurant.
 */
export function getQuickStartProgress(input: {
  hasRestaurant: boolean;
  menuCount: number;
  tableCount: number;
  orderCount: number;
  isPublished: boolean;
}): QuickStartProgress {
  const steps: Record<QuickStartStepId, boolean> = {
    restaurant: input.hasRestaurant,
    menu: input.menuCount > 0,
    table: input.tableCount > 0,
    qr: input.tableCount > 0 && input.isPublished,
    testOrder: input.orderCount > 0,
  };

  const completed = QUICK_START_STEP_IDS.filter((id) => steps[id]).length;
  const total = QUICK_START_STEP_IDS.length;

  return {
    steps,
    completed,
    total,
    percent: Math.round((completed / total) * 100),
    next: QUICK_START_STEP_IDS.find((id) => !steps[id]) ?? null,
  };
}

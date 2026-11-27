import type { MemberRole } from "@/types/database";

export type RestaurantOption = {
  id: string;
  name: string;
  role: MemberRole;
};

/** React keys and tenant cookies identify restaurants, not membership rows. */
export function uniqueRestaurantOptions(
  options: RestaurantOption[],
): RestaurantOption[] {
  const byId = new Map<string, RestaurantOption>();
  for (const option of options) {
    if (!byId.has(option.id)) {
      byId.set(option.id, option);
    }
  }
  return [...byId.values()];
}

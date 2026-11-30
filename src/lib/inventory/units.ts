/**
 * Common inventory units. These are labels only; stock is not converted.
 * Existing custom values remain valid in the database and are kept visible.
 */
export const INVENTORY_UNITS = [
  "unit",
  "each",
  "slice",
  "portion",
  "case",
  "pack",
  "kg",
  "g",
  "mg",
  "lb",
  "oz",
  "L",
  "mL",
  "cup",
  "tsp",
  "tbsp",
] as const;

export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

export function isInventoryUnit(value: string): value is InventoryUnit {
  return (INVENTORY_UNITS as readonly string[]).includes(value);
}

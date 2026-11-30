/** Shared low-stock rule for the dashboard and inventory manager. */
export function isLowStock(quantity: number, threshold: number): boolean {
  return quantity <= threshold;
}

/** No stock left. Kept separate from low-stock so screens can distinguish it. */
export function isOutOfStock(quantity: number): boolean {
  return quantity <= 0;
}

export type InventoryStockStatus = "inStock" | "lowStock" | "outOfStock";

/** Mutually exclusive status for filtering and badges. */
export function inventoryStockStatus(
  quantity: number,
  threshold: number,
): InventoryStockStatus {
  if (isOutOfStock(quantity)) {
    return "outOfStock";
  }
  if (isLowStock(quantity, threshold)) {
    return "lowStock";
  }
  return "inStock";
}

export type InventoryStatusFilter = "all" | InventoryStockStatus;

export const INVENTORY_STATUS_FILTERS = [
  "all",
  "inStock",
  "lowStock",
  "outOfStock",
] as const satisfies readonly InventoryStatusFilter[];

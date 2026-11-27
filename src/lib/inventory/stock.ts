/** Shared low-stock rule for the dashboard and inventory manager. */
export function isLowStock(quantity: number, threshold: number): boolean {
  return quantity <= threshold;
}

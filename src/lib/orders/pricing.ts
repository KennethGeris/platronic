export type OrderPricingLine = {
  unitPriceCents: number;
  taxRateBps: number;
  quantity: number;
};

/**
 * Server-side totals. Prices and tax rates always come from the tenant's menu,
 * never from the order form.
 */
export function calculateOrderTotals(lines: OrderPricingLine[]): {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
} {
  let subtotalCents = 0;
  let taxCents = 0;

  for (const line of lines) {
    const lineTotal = line.unitPriceCents * line.quantity;
    subtotalCents += lineTotal;
    taxCents += Math.round((lineTotal * line.taxRateBps) / 10_000);
  }

  return {
    subtotalCents,
    taxCents,
    totalCents: subtotalCents + taxCents,
  };
}

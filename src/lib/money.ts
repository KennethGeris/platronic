const CURRENCY = "CAD";

/**
 * Format integer cents as a localized CAD amount.
 * Default locale is en-CA; pass fr-CA for French formatting.
 */
export function formatCurrency(
  cents: number,
  locale: string = "en-CA",
  currency: string = CURRENCY,
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(cents / 100);
}

/**
 * Parse a user-entered amount such as "12", "12.5", or "12,50" into cents.
 * Returns null for invalid or negative input.
 */
export function parseAmountToCents(input: string): number | null {
  const normalized = input.trim().replace(/\s/g, "").replace(",", ".");
  if (!normalized) {
    return null;
  }

  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) {
    return null;
  }

  const [whole, fraction = ""] = normalized.split(".");
  const paddedFraction = fraction.padEnd(2, "0").slice(0, 2);
  return Number(whole) * 100 + Number(paddedFraction);
}

/** Convert cents to a plain input value such as "12.50". */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

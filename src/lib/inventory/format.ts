const leadingPackSize = /^(\d+(?:[.,]\d{1,2})?)(?:\s+(.+))?$/;
const trailingPackSize = /^(.+?)\s+(\d+(?:[.,]\d{1,2})?)$/;

/**
 * Renders a quantity with its unit. Some existing rows contain a pack size in
 * the unit column (for example `0.5` or `0.5 kg`), which used to appear as a
 * stray decimal after the quantity. Make that relationship explicit instead.
 */
export function formatInventoryMeasurement(
  value: number,
  rawUnit: string,
  locale: string,
): string {
  const quantity = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  }).format(value);
  const unit = rawUnit.trim();

  if (!unit) {
    return quantity;
  }

  const leading = unit.match(leadingPackSize);
  if (leading) {
    const [, packSize, label] = leading;
    return label
      ? `${quantity} × ${packSize} ${label}`
      : `${quantity} × ${packSize}`;
  }

  const trailing = unit.match(trailingPackSize);
  if (trailing) {
    const [, label, packSize] = trailing;
    return `${quantity} ${label} × ${packSize}`;
  }

  return `${quantity} ${unit}`;
}

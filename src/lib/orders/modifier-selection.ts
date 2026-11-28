import type { PublicMenuModifier } from "./types";

/**
 * Default-on choices are derived as checked so clients never have to store
 * them. Opting out is an explicit ID in `removedIds`; omission always keeps the
 * included ingredient.
 */
export function isModifierSelected(
  modifier: PublicMenuModifier,
  selectedIds: readonly string[],
  removedIds: readonly string[],
): boolean {
  return modifier.isDefault
    ? !removedIds.includes(modifier.id)
    : selectedIds.includes(modifier.id);
}

/** Effective IDs for display/pricing, including kept defaults with a zero delta. */
export function effectiveSelectedIds(
  modifiers: readonly PublicMenuModifier[],
  selectedIds: readonly string[],
  removedIds: readonly string[],
): string[] {
  return modifiers
    .filter((modifier) => isModifierSelected(modifier, selectedIds, removedIds))
    .map((modifier) => modifier.id);
}

/** Symmetric cap: selected add-ons plus explicit default removals must fit. */
export function nextModifierSelectionCounts(
  modifiers: readonly PublicMenuModifier[],
  selectedIds: readonly string[],
  removedIds: readonly string[],
  toggled: PublicMenuModifier,
): { selectedCount: number; removedCount: number } | null {
  const wasSelected = isModifierSelected(toggled, selectedIds, removedIds);
  const selectedCount = effectiveSelectedIds(
    modifiers,
    selectedIds,
    removedIds,
  ).length;

  if (toggled.isDefault) {
    return {
      selectedCount: selectedCount + (wasSelected ? -1 : 1),
      removedCount: removedIds.length + (wasSelected ? 1 : -1),
    };
  }
  return {
    selectedCount: selectedCount + (wasSelected ? -1 : 1),
    removedCount: removedIds.length,
  };
}

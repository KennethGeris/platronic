/**
 * Returns the French value when one was supplied, otherwise the English value.
 *
 * Applied when menu rows are saved, snapshotted into orders, and rendered so a
 * missing translation never shows up as an empty label.
 */
export function localizedText(
  english: string | null | undefined,
  french: string | null | undefined,
  isFrench: boolean,
): string {
  return isFrench && french?.trim() ? french : (english ?? "");
}

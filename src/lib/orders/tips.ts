import { parseAmountToCents } from "@/lib/money";

/** Server-side cap on a single optional tip ($100 CAD). */
export const MAX_TIP_CENTS = 10_000;
export const TIP_PERCENT_PRESETS = [10, 15, 20] as const;
export const NO_TIP = { mode: "none" } as const;

/** The untrusted shape received from a guest checkout. */
export type TipInput =
  | { mode: "none" }
  | { mode: "percent"; percent: number }
  | { mode: "flat"; amount: string };

/** The canonical shape used for calculations and idempotency fingerprints. */
export type TipSelection =
  | { mode: "none" }
  | { mode: "percent"; percent: number }
  | { mode: "flat"; amountCents: number };

export function normalizeTipInput(input: TipInput | null | undefined): TipSelection | null {
  if (!input) {
    return NO_TIP;
  }
  if (input.mode === "none") {
    return NO_TIP;
  }
  if (input.mode === "percent") {
    return Number.isInteger(input.percent) &&
      input.percent >= 1 &&
      input.percent <= 30
      ? { mode: "percent", percent: input.percent }
      : null;
  }
  const amountCents = parseAmountToCents(input.amount);
  return amountCents !== null &&
    amountCents > 0 &&
    amountCents <= MAX_TIP_CENTS
    ? { mode: "flat", amountCents }
    : null;
}

export function normalizeTipSelection(
  input: TipSelection | null | undefined,
): TipSelection | null {
  if (!input) {
    return NO_TIP;
  }
  if (input.mode === "none") {
    return NO_TIP;
  }
  if (input.mode === "percent") {
    return Number.isInteger(input.percent) &&
      input.percent >= 1 &&
      input.percent <= 30
      ? { mode: "percent", percent: input.percent }
      : null;
  }
  return Number.isInteger(input.amountCents) &&
    input.amountCents > 0 &&
    input.amountCents <= MAX_TIP_CENTS
    ? { mode: "flat", amountCents: input.amountCents }
    : null;
}

/** Tip cents are always derived from the server-priced pre-tax subtotal. */
export function calculateTipCents(
  subtotalCents: number,
  tip: TipInput | TipSelection,
): number {
  if (!Number.isInteger(subtotalCents) || subtotalCents < 0) {
    throw new Error("Invalid tip subtotal");
  }
  const selection =
    "amount" in tip ? normalizeTipInput(tip) : normalizeTipSelection(tip);
  if (!selection) {
    throw new Error("Invalid tip selection");
  }
  if (selection.mode === "none") {
    return 0;
  }
  if (selection.mode === "flat") {
    return selection.amountCents;
  }
  // Percentage tips use the same $100 ceiling as flat tips so the payable
  // total can never exceed the documented server-side maximum.
  return Math.min(
    Math.round((subtotalCents * selection.percent) / 100),
    MAX_TIP_CENTS,
  );
}

/** Safe display estimate; invalid in-progress input contributes zero. */
export function previewTipCents(
  subtotalCents: number,
  tip: TipInput,
): number {
  const selection = normalizeTipInput(tip);
  if (!selection) {
    return 0;
  }
  return calculateTipCents(subtotalCents, selection);
}

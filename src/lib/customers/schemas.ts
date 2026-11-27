import { z } from "zod";

export const MAX_POINTS_DELTA = 100_000;

/** Lowercase, trim, and treat blank email values as absent. */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") {
    return null;
  }
  const value = input.trim().toLowerCase();
  return value.length > 0 ? value : null;
}

/**
 * Keep an optional leading `+` and digits only. This gives a stable value for
 * duplicate checks and digit-based search without assuming a country code.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") {
    return null;
  }
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 0) {
    return null;
  }
  return `${hasPlus ? "+" : ""}${digits}`;
}

const emailSchema = z.email().nullable();
const phoneSchema = z.string().regex(/^\+?\d{7,15}$/, "Invalid phone number").nullable();

export const customerEmailSchema = z.preprocess(normalizeEmail, emailSchema);
export const customerPhoneSchema = z.preprocess(normalizePhone, phoneSchema);
export const customerNameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(120);
export const customerNotesSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() ? value.trim() : null),
  z.string().max(1000).nullable(),
);

export const customerSchema = z.object({
  name: customerNameSchema,
  email: customerEmailSchema,
  phone: customerPhoneSchema,
  notes: customerNotesSchema,
});

export const customerIdSchema = z.string().uuid();
export const loyaltyReasonSchema = z
  .string()
  .trim()
  .min(1, "Reason is required")
  .max(280);

/** Accepts "+5", "-3", and numbers, but never zero, fractions, or huge values. */
export function parsePointsDelta(input: unknown): number | null {
  const raw =
    typeof input === "number"
      ? String(input)
      : typeof input === "string"
        ? input.trim()
        : "";

  if (!/^[+-]?\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value === 0) {
    return null;
  }
  return Math.abs(value) <= MAX_POINTS_DELTA ? value : null;
}

export function isValidPointsDelta(delta: number): boolean {
  return (
    Number.isSafeInteger(delta) &&
    delta !== 0 &&
    Math.abs(delta) <= MAX_POINTS_DELTA
  );
}

export const pointsDeltaSchema = z.preprocess(
  parsePointsDelta,
  z.number().refine(isValidPointsDelta, "Invalid points delta"),
);

export const loyaltyAdjustmentSchema = z.object({
  customerId: customerIdSchema,
  pointsDelta: pointsDeltaSchema,
  reason: loyaltyReasonSchema,
  manualCorrection: z.boolean(),
});

export type CustomerInput = z.infer<typeof customerSchema>;
export type LoyaltyAdjustmentInput = z.infer<typeof loyaltyAdjustmentSchema>;

/** Returns null for non-integer or overflowing arithmetic. */
export function calculatePointsBalance(
  balance: number,
  delta: number,
): number | null {
  if (!Number.isSafeInteger(balance) || !Number.isSafeInteger(delta)) {
    return null;
  }
  const next = balance + delta;
  return Number.isSafeInteger(next) ? next : null;
}

export type PointsAdjustmentIssue =
  | "invalidPoints"
  | "negativeBalance"
  | "manualCorrectionForbidden"
  | null;

export function validatePointsAdjustment({
  balance,
  delta,
  manualCorrection,
  canManuallyCorrect,
}: {
  balance: number;
  delta: number;
  manualCorrection: boolean;
  canManuallyCorrect: boolean;
}): PointsAdjustmentIssue {
  if (!isValidPointsDelta(delta)) {
    return "invalidPoints";
  }
  if (manualCorrection && !canManuallyCorrect) {
    return "manualCorrectionForbidden";
  }
  const next = calculatePointsBalance(balance, delta);
  if (next === null) {
    return "invalidPoints";
  }
  if (next < 0 && !(manualCorrection && canManuallyCorrect)) {
    return "negativeBalance";
  }
  return null;
}

export type CustomerSearchFields = {
  name: string;
  email: string | null;
  phone: string | null;
};

function foldSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase();
}

/** Matches name/email text, plus phone digits so "613 555" finds "613-555-0123". */
export function customerMatchesSearch<T extends CustomerSearchFields>(
  customer: T,
  query: string,
): boolean {
  const term = foldSearchText(query.trim());
  if (!term) {
    return true;
  }

  const haystack = foldSearchText(
    [customer.name, customer.email ?? "", customer.phone ?? ""].join(" "),
  );
  if (haystack.includes(term)) {
    return true;
  }

  const digits = term.replace(/\D/g, "");
  const phoneDigits = normalizePhone(customer.phone ?? "")?.replace(/\D/g, "") ?? "";
  return digits.length > 0 && phoneDigits.includes(digits);
}

export function filterCustomers<T extends CustomerSearchFields>(
  customers: readonly T[],
  query: string,
): T[] {
  return customers.filter((customer) => customerMatchesSearch(customer, query));
}

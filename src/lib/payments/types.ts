import { createHash } from "node:crypto";

/**
 * Shared payment adapter contract. Inputs and outputs use integer CAD cents and
 * provider references only; raw card numbers and other card data never enter
 * this layer.
 */
export type PaymentCurrency = "CAD";

export type PaymentProviderId = "cash" | "interac" | "stripe";
export type PaymentProviderMode = "counter" | "gateway";

export type PaymentState =
  | "requires_capture"
  | "captured"
  | "refunded"
  | "failed";

export type PaymentErrorCode =
  | "not_configured"
  | "invalid_amount"
  | "invalid_request"
  | "unauthorized"
  | "not_found"
  | "conflict"
  | "card_declined"
  | "rate_limited"
  | "provider_error"
  | "unknown";

export type PaymentError = {
  code: PaymentErrorCode;
  message: string;
  retryable: boolean;
  providerRef?: string;
  statusCode?: number;
};

export type PaymentSuccess = {
  ok: true;
  provider: PaymentProviderId;
  /** Provider reference (Stripe PaymentIntent id or a counter receipt key). */
  reference: string;
  state: PaymentState;
  amountCents: number;
  currency: PaymentCurrency;
};

export type PaymentFailure = { ok: false; error: PaymentError };
export type PaymentResult = PaymentSuccess | PaymentFailure;

export type PaymentAmountInput = {
  amountCents: number;
  currency: PaymentCurrency;
};

export type PaymentAuthorizeInput = PaymentAmountInput & {
  restaurantId: string;
  orderId: string;
  /** PaymentMethod id for a future card flow. Never pass raw card data. */
  paymentMethodRef?: string;
  description?: string;
  idempotencyKey?: string;
  metadata?: Record<string, string>;
};

export type PaymentCaptureInput = {
  paymentReference: string;
  amountCents: number;
  currency?: PaymentCurrency;
  idempotencyKey?: string;
};

export type PaymentRefundInput = {
  paymentReference: string;
  amountCents: number;
  currency?: PaymentCurrency;
  reason?: string;
  idempotencyKey?: string;
};

export type PaymentStatusInput = {
  paymentReference: string;
  /** Counter adapters do not retain state, so callers pass the recorded amount. */
  amountCents?: number;
};

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly mode: PaymentProviderMode;
  authorize(input: PaymentAuthorizeInput): Promise<PaymentResult>;
  capture(input: PaymentCaptureInput): Promise<PaymentResult>;
  refund(input: PaymentRefundInput): Promise<PaymentResult>;
  status(input: PaymentStatusInput): Promise<PaymentResult>;
}

/** Convert dollars (number or string) to integer cents. "12,50" is accepted. */
export function cadDollarsToCents(value: number | string): number | null {
  const text =
    typeof value === "number"
      ? Number.isFinite(value)
        ? value.toString()
        : ""
      : value.trim().replace(/\s/g, "").replace(",", ".");

  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) {
    return null;
  }

  const [dollars, fraction = ""] = text.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function validateCadCents(amountCents: number): boolean {
  return Number.isSafeInteger(amountCents) && amountCents > 0;
}

/**
 * Stable, scope-separated idempotency key. The hash keeps arbitrary order and
 * restaurant identifiers out of logs and HTTP headers while staying safe for
 * Stripe and POS pilots.
 */
export function createIdempotencyKey(
  scope: string,
  ...parts: readonly (string | number | null | undefined)[]
): string {
  const safeScope =
    scope
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "key";
  const payload = [scope, ...parts.map((part) => part ?? "")]
    .map((part) => String(part))
    .join("|");
  const digest = createHash("sha256").update(payload).digest("hex").slice(0, 32);
  return `${safeScope}_${digest}`;
}

export function paymentSuccess(
  input: Omit<PaymentSuccess, "ok" | "currency"> & {
    currency?: PaymentCurrency;
  },
): PaymentSuccess {
  const { currency = "CAD", ...rest } = input;
  return { ok: true, currency, ...rest };
}

export function paymentFailure(
  code: PaymentErrorCode,
  message: string,
  options: Partial<
    Pick<PaymentError, "retryable" | "providerRef" | "statusCode">
  > = {},
): PaymentFailure {
  return { ok: false, error: { code, message, retryable: false, ...options } };
}

export function invalidAmountResult(): PaymentFailure {
  return paymentFailure(
    "invalid_amount",
    "Payment amount must be a positive whole number of CAD cents.",
  );
}

export function invalidReferenceResult(): PaymentFailure {
  return paymentFailure(
    "invalid_request",
    "A payment reference is required.",
  );
}

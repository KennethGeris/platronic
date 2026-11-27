import "server-only";

import {
  createIdempotencyKey,
  invalidAmountResult,
  invalidReferenceResult,
  paymentFailure,
  paymentSuccess,
  validateCadCents,
  type PaymentError,
  type PaymentErrorCode,
  type PaymentProvider,
  type PaymentState,
  type PaymentSuccess,
} from "./types";

const STRIPE_API_BASE = "https://api.stripe.com/v1";
const ALLOWED_REFUND_REASONS = new Set([
  "duplicate",
  "fraudulent",
  "requested_by_customer",
]);

type StripeObject = Record<string, unknown>;

/** Status-only check: returns a boolean, never the key itself. */
export function isStripeConfigured(): boolean {
  return (
    typeof process !== "undefined" &&
    Boolean(process.env.STRIPE_SECRET_KEY?.trim())
  );
}

function readSecretKey(): string | null {
  if (typeof window !== "undefined") {
    throw new Error("The Stripe provider is server-only.");
  }
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  return key || null;
}

function errorPayload(payload: unknown): StripeObject | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const error = (payload as StripeObject).error;
  return error && typeof error === "object" ? (error as StripeObject) : null;
}

function mappedCode(
  code: string,
  status: number,
): { code: PaymentErrorCode; retryable: boolean } {
  switch (code) {
    case "card_declined":
    case "expired_card":
    case "incorrect_cvc":
    case "incorrect_number":
    case "payment_intent_authentication_failure":
      return { code: "card_declined", retryable: false };
    case "invalid_api_key":
    case "authentication_required":
      return { code: "unauthorized", retryable: false };
    case "resource_missing":
      return { code: "not_found", retryable: false };
    case "idempotency_error":
    case "idempotency_key_in_use":
      return { code: "conflict", retryable: false };
    case "rate_limit":
      return { code: "rate_limited", retryable: true };
    default:
      break;
  }

  if (status === 401 || status === 403) {
    return { code: "unauthorized", retryable: false };
  }
  if (status === 402) {
    return { code: "card_declined", retryable: false };
  }
  if (status === 404) {
    return { code: "not_found", retryable: false };
  }
  if (status === 409) {
    return { code: "conflict", retryable: false };
  }
  if (status === 429) {
    return { code: "rate_limited", retryable: true };
  }
  if (status >= 500) {
    return { code: "provider_error", retryable: true };
  }
  if (status === 400 || status === 422) {
    return { code: "invalid_request", retryable: false };
  }
  return { code: "unknown", retryable: false };
}

/** Pure mapper used by every Stripe call. Never echoes credentials. */
export function mapStripeError(status: number, payload: unknown): PaymentError {
  const error = errorPayload(payload);
  const rawCode =
    typeof error?.code === "string" ? error.code.toLowerCase() : "";
  const mapped = mappedCode(rawCode, status);
  const rawMessage =
    typeof error?.message === "string" ? error.message.trim().slice(0, 200) : "";

  // Credentials and 5xx details can contain sensitive text; use safe copy.
  const message =
    mapped.code === "unauthorized"
      ? "Payment provider credentials are invalid."
      : mapped.code === "provider_error"
        ? "Payment provider is temporarily unavailable."
        : rawMessage || "The payment provider rejected the request.";

  return {
    code: mapped.code,
    message,
    retryable: mapped.retryable,
    statusCode: status,
  };
}

async function parseJson(response: Response): Promise<StripeObject | null> {
  try {
    const payload: unknown = await response.json();
    if (payload && typeof payload === "object") {
      return payload as StripeObject;
    }
  } catch {
    // Empty or non-JSON error bodies are mapped generically below.
  }
  return null;
}

type StripeRequestResult =
  | { ok: true; data: StripeObject }
  | { ok: false; error: PaymentError };

async function stripeRequest(
  path: string,
  body: URLSearchParams | null,
  idempotencyKey?: string,
): Promise<StripeRequestResult> {
  const secretKey = readSecretKey();
  if (!secretKey) {
    return {
      ok: false,
      error: {
        code: "not_configured",
        message: "Stripe is not configured on this server.",
        retryable: false,
      },
    };
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    Accept: "application/json",
  };
  if (body) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  let response: Response;
  try {
    response = await fetch(`${STRIPE_API_BASE}${path}`, {
      method: body ? "POST" : "GET",
      headers,
      body: body ?? undefined,
      cache: "no-store",
    });
  } catch {
    return {
      ok: false,
      error: {
        code: "provider_error",
        message: "Payment provider is temporarily unavailable.",
        retryable: true,
      },
    };
  }

  const payload = await parseJson(response);
  if (!response.ok) {
    return { ok: false, error: mapStripeError(response.status, payload) };
  }
  return { ok: true, data: payload ?? {} };
}

function amountFrom(data: StripeObject, fallback: number): number {
  const value = data.amount_received ?? data.amount ?? data.amount_cents;
  return typeof value === "number" && validateCadCents(value) ? value : fallback;
}

/**
 * Never send a caller-supplied value verbatim to a third party: it could contain
 * identifiers or notes. Hashing it with an action scope also prevents keys from
 * different Stripe operations colliding.
 */
function stripeIdempotencyKey(
  scope: string,
  callerKey: string | undefined,
  ...parts: readonly (string | number | null | undefined)[]
): string {
  return createIdempotencyKey(scope, callerKey?.trim() ?? "", ...parts);
}

/** Pure Stripe status mapping, shared by create/capture/status responses. */
export function stripeStateFrom(
  data: StripeObject,
  fallback: PaymentState,
): PaymentState {
  const status = typeof data.status === "string" ? data.status : "";
  if (data.refunded === true) {
    return "refunded";
  }
  if (status === "succeeded" || status === "paid") {
    return "captured";
  }
  if (
    status === "requires_capture" ||
    status === "processing" ||
    status === "requires_action" ||
    status === "requires_confirmation" ||
    status === "requires_payment_method"
  ) {
    return "requires_capture";
  }
  if (status === "failed" || status === "canceled") {
    return "failed";
  }
  return fallback;
}

function resultFrom(
  provider: PaymentSuccess["provider"],
  data: StripeObject,
  fallback: PaymentState,
  fallbackAmount: number,
): PaymentSuccess {
  const reference = typeof data.id === "string" ? data.id : "";
  return paymentSuccess({
    provider,
    reference,
    state: stripeStateFrom(data, fallback),
    amountCents: amountFrom(data, fallbackAmount),
  });
}

/**
 * Stripe gateway adapter. Card details are handled by Stripe; this module only
 * sends references, amounts in CAD cents, and idempotency keys.
 */
export const stripePaymentProvider: PaymentProvider = {
  id: "stripe",
  mode: "gateway",

  async authorize(input) {
    if (input.currency !== "CAD") {
      return paymentFailure("invalid_request", "Only CAD is supported.");
    }
    if (!validateCadCents(input.amountCents)) {
      return invalidAmountResult();
    }

    const body = new URLSearchParams({
      amount: String(input.amountCents),
      currency: "cad",
      capture_method: "manual",
      confirm: "false",
      "metadata[order_id]": input.orderId,
      "metadata[restaurant_id]": input.restaurantId,
    });
    if (input.paymentMethodRef) {
      body.set("payment_method", input.paymentMethodRef);
    }
    if (input.description) {
      body.set("description", input.description);
    }

    const key = stripeIdempotencyKey(
      "stripe-authorize",
      input.idempotencyKey,
      input.restaurantId,
      input.orderId,
      input.amountCents,
    );

    const response = await stripeRequest("/payment_intents", body, key);
    if (!response.ok) {
      return { ok: false, error: response.error };
    }
    const result = resultFrom(
      "stripe",
      response.data,
      "requires_capture",
      input.amountCents,
    );
    return result.reference
      ? result
      : paymentFailure("provider_error", "Stripe did not return a reference.");
  },

  async capture(input) {
    if (input.currency && input.currency !== "CAD") {
      return paymentFailure("invalid_request", "Only CAD is supported.");
    }
    if (!validateCadCents(input.amountCents)) {
      return invalidAmountResult();
    }
    if (!input.paymentReference.trim()) {
      return invalidReferenceResult();
    }

    const body = new URLSearchParams({
      amount_to_capture: String(input.amountCents),
    });
    const key = stripeIdempotencyKey(
      "stripe-capture",
      input.idempotencyKey,
      input.paymentReference,
      input.amountCents,
    );

    const response = await stripeRequest(
      `/payment_intents/${encodeURIComponent(input.paymentReference)}/capture`,
      body,
      key,
    );
    if (!response.ok) {
      return { ok: false, error: response.error };
    }
    return resultFrom("stripe", response.data, "captured", input.amountCents);
  },

  async refund(input) {
    if (input.currency && input.currency !== "CAD") {
      return paymentFailure("invalid_request", "Only CAD is supported.");
    }
    if (!validateCadCents(input.amountCents)) {
      return invalidAmountResult();
    }
    if (!input.paymentReference.trim()) {
      return invalidReferenceResult();
    }

    const body = new URLSearchParams({
      payment_intent: input.paymentReference,
      amount: String(input.amountCents),
    });
    if (input.reason && ALLOWED_REFUND_REASONS.has(input.reason)) {
      body.set("reason", input.reason);
    }
    const key = stripeIdempotencyKey(
      "stripe-refund",
      input.idempotencyKey,
      input.paymentReference,
      input.amountCents,
      input.reason ?? "",
    );

    const response = await stripeRequest("/refunds", body, key);
    if (!response.ok) {
      return { ok: false, error: response.error };
    }
    return paymentSuccess({
      provider: "stripe",
      reference:
        typeof response.data.id === "string"
          ? response.data.id
          : input.paymentReference,
      state: "refunded",
      amountCents: amountFrom(response.data, input.amountCents),
    });
  },

  async status(input) {
    if (!input.paymentReference.trim()) {
      return invalidReferenceResult();
    }

    const response = await stripeRequest(
      `/payment_intents/${encodeURIComponent(input.paymentReference)}`,
      null,
    );
    if (!response.ok) {
      return { ok: false, error: response.error };
    }
    return resultFrom(
      "stripe",
      response.data,
      "requires_capture",
      input.amountCents ?? 0,
    );
  },
};

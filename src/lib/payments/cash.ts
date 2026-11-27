import {
  createIdempotencyKey,
  invalidAmountResult,
  invalidReferenceResult,
  paymentFailure,
  paymentSuccess,
  validateCadCents,
  type PaymentProvider,
} from "./types";

/**
 * Cash is recorded at the counter. There is no network call, no card data, and
 * no authorization hold: capture is the staff confirmation of cash received.
 */
export const cashPaymentProvider: PaymentProvider = {
  id: "cash",
  mode: "counter",

  async authorize(input) {
    if (input.currency !== "CAD") {
      return paymentFailure("invalid_request", "Only CAD is supported.");
    }
    if (!validateCadCents(input.amountCents)) {
      return invalidAmountResult();
    }

    const reference = createIdempotencyKey(
      "cash-counter",
      input.restaurantId,
      input.orderId,
      "authorize",
      input.idempotencyKey ?? "",
    );

    return paymentSuccess({
      provider: "cash",
      reference,
      state: "requires_capture",
      amountCents: input.amountCents,
    });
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

    return paymentSuccess({
      provider: "cash",
      reference: input.paymentReference,
      state: "captured",
      amountCents: input.amountCents,
    });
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

    return paymentSuccess({
      provider: "cash",
      reference: input.paymentReference,
      state: "refunded",
      amountCents: input.amountCents,
    });
  },

  async status(input) {
    if (!input.paymentReference.trim()) {
      return invalidReferenceResult();
    }
    if (
      input.amountCents !== undefined &&
      !validateCadCents(input.amountCents)
    ) {
      return invalidAmountResult();
    }

    return paymentSuccess({
      provider: "cash",
      reference: input.paymentReference,
      state: "captured",
      amountCents: input.amountCents ?? 0,
    });
  },
};

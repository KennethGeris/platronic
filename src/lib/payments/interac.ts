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
 * Interac at the counter is a staff-recorded payment. There is no network call,
 * no card data, and no online debit flow in this adapter.
 */
export const interacPaymentProvider: PaymentProvider = {
  id: "interac",
  mode: "counter",

  async authorize(input) {
    if (input.currency !== "CAD") {
      return paymentFailure("invalid_request", "Only CAD is supported.");
    }
    if (!validateCadCents(input.amountCents)) {
      return invalidAmountResult();
    }

    const reference = createIdempotencyKey(
      "interac-counter",
      input.restaurantId,
      input.orderId,
      "authorize",
      input.idempotencyKey ?? "",
    );

    return paymentSuccess({
      provider: "interac",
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
      provider: "interac",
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
      provider: "interac",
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
      provider: "interac",
      reference: input.paymentReference,
      state: "captured",
      amountCents: input.amountCents ?? 0,
    });
  },
};

import "server-only";

import { cashPaymentProvider } from "./cash";
import { interacPaymentProvider } from "./interac";
import { isStripeConfigured, stripePaymentProvider } from "./stripe";
import type {
  PaymentProvider,
  PaymentProviderId,
  PaymentProviderMode,
} from "./types";

export {
  cadDollarsToCents,
  createIdempotencyKey,
  invalidAmountResult,
  paymentFailure,
  paymentSuccess,
  validateCadCents,
} from "./types";
export type {
  PaymentAuthorizeInput,
  PaymentCaptureInput,
  PaymentCurrency,
  PaymentError,
  PaymentFailure,
  PaymentProvider,
  PaymentProviderId,
  PaymentProviderMode,
  PaymentRefundInput,
  PaymentResult,
  PaymentState,
  PaymentStatusInput,
  PaymentSuccess,
} from "./types";

export type PaymentProviderStatus = {
  id: PaymentProviderId;
  mode: PaymentProviderMode;
  configured: boolean;
};

/** Env-derived status only. No key material is returned to callers. */
export function listPaymentProviders(): PaymentProviderStatus[] {
  return [
    { id: "cash", mode: "counter", configured: true },
    { id: "interac", mode: "counter", configured: true },
    { id: "stripe", mode: "gateway", configured: isStripeConfigured() },
  ];
}

export function getPaymentProvider(id: string): PaymentProvider {
  switch (id) {
    case "cash":
      return cashPaymentProvider;
    case "interac":
      return interacPaymentProvider;
    case "stripe":
      return stripePaymentProvider;
    default:
      throw new Error(`Unknown payment provider: ${id}`);
  }
}

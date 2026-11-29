import type { BillFormState } from "./types";

/**
 * A payment id is an idempotency key, so repeated submits of one tender reuse
 * it. Once the tender completes, the key is spent and the next partial payment
 * needs a fresh id; otherwise the RPC's replay branch silently skips it.
 */
export function shouldRotatePaymentId(state: BillFormState): boolean {
  return state.success === true;
}

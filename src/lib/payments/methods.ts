import type { PaymentMethod } from "@/types/database";

export type CounterPaymentMethod = "cash" | "interac";

/**
 * Staff tender forms only support cash and Interac in this MVP. Card remains a
 * provider setting, so it must never be offered as a counter method. A null
 * value means the restaurant has not saved settings yet and keeps the legacy
 * two-method fallback used by the server action.
 */
export function counterPaymentMethods(
  methods: readonly PaymentMethod[] | null | undefined,
): CounterPaymentMethod[] {
  const enabled = new Set<PaymentMethod>(methods ?? ["cash", "interac"]);
  return (["cash", "interac"] as const).filter((method) => enabled.has(method));
}

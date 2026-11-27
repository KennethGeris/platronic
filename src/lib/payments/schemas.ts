import { z } from "zod";

export const ENABLED_PAYMENT_METHODS = ["cash", "card", "interac"] as const;

export const paymentSettingsSchema = z.object({
  paymentMethods: z
    .array(z.enum(ENABLED_PAYMENT_METHODS))
    .min(1)
    .max(ENABLED_PAYMENT_METHODS.length)
    .refine((methods) => new Set(methods).size === methods.length)
    // Card is a gateway method and is not in the guest cart or the counter
    // tender form in this MVP, so at least one staff-recordable method is needed.
    .refine((methods) => methods.some((method) => method !== "card")),
  posMode: z.enum(["demo", "export"]),
});

export type PaymentSettingsInput = z.infer<typeof paymentSettingsSchema>;

import { describe, expect, it } from "vitest";
import { shouldRotatePaymentId } from "@/lib/bills/payment-id";

describe("shouldRotatePaymentId", () => {
  it("rotates the id after a completed tender", () => {
    expect(shouldRotatePaymentId({ success: true })).toBe(true);
  });

  it("keeps the id so a retried submit stays idempotent", () => {
    expect(shouldRotatePaymentId({})).toBe(false);
    expect(shouldRotatePaymentId({ error: "invalidInput" })).toBe(false);
    expect(shouldRotatePaymentId({ error: "generic" })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { counterPaymentMethods } from "@/lib/payments/methods";

describe("counterPaymentMethods", () => {
  it("keeps the legacy fallback when settings are missing", () => {
    expect(counterPaymentMethods(null)).toEqual(["cash", "interac"]);
    expect(counterPaymentMethods(undefined)).toEqual(["cash", "interac"]);
  });

  it("honors a strict subset of enabled methods", () => {
    expect(counterPaymentMethods(["cash"])).toEqual(["cash"]);
    expect(counterPaymentMethods(["interac"])).toEqual(["interac"]);
    expect(counterPaymentMethods(["cash", "interac"])).toEqual([
      "cash",
      "interac",
    ]);
  });

  it("ignores gateway-only and unknown methods", () => {
    expect(counterPaymentMethods(["card"])).toEqual([]);
    expect(counterPaymentMethods(["cash", "card", "other"])).toEqual(["cash"]);
  });
});

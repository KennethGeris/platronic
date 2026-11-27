import { describe, expect, it } from "vitest";
import {
  calculatePointsBalance,
  customerEmailSchema,
  customerMatchesSearch,
  customerPhoneSchema,
  filterCustomers,
  normalizeEmail,
  normalizePhone,
  parsePointsDelta,
  pointsDeltaSchema,
  validatePointsAdjustment,
} from "@/lib/customers/schemas";
import type { CustomerView } from "@/lib/customers/types";

describe("email and phone normalization", () => {
  it("lowercases and trims emails, mapping blanks to null", () => {
    expect(normalizeEmail("  Ada@Example.COM  ")).toBe("ada@example.com");
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
    expect(customerEmailSchema.parse("  Ada@Example.COM ")).toBe(
      "ada@example.com",
    );
    expect(customerEmailSchema.parse("")).toBeNull();
    expect(customerEmailSchema.safeParse("not-an-email").success).toBe(false);
  });

  it("keeps an optional plus prefix and strips phone punctuation", () => {
    expect(normalizePhone(" (613) 555-0123 ")).toBe("6135550123");
    expect(normalizePhone("+1 (613) 555.0123")).toBe("+16135550123");
    expect(normalizePhone("call me")).toBeNull();
    expect(customerPhoneSchema.parse("")).toBeNull();
    expect(customerPhoneSchema.safeParse("123").success).toBe(false);
    expect(customerPhoneSchema.safeParse("+16135550123").success).toBe(true);
  });
});

describe("points delta validation", () => {
  it("accepts signed whole numbers and rejects zero or invalid input", () => {
    expect(parsePointsDelta("+5")).toBe(5);
    expect(parsePointsDelta("-3")).toBe(-3);
    expect(parsePointsDelta(7)).toBe(7);
    expect(parsePointsDelta("0")).toBeNull();
    expect(parsePointsDelta("1.5")).toBeNull();
    expect(parsePointsDelta("abc")).toBeNull();
    expect(parsePointsDelta(100_001)).toBeNull();
    expect(pointsDeltaSchema.safeParse(" -3 ").success).toBe(true);
    expect(pointsDeltaSchema.safeParse("0").success).toBe(false);
  });

  it("only permits a negative balance with a manager-approved correction", () => {
    const wouldGoNegative = {
      balance: 2,
      delta: -3,
      manualCorrection: false,
      canManuallyCorrect: true,
    };

    expect(validatePointsAdjustment(wouldGoNegative)).toBe("negativeBalance");
    expect(
      validatePointsAdjustment({ ...wouldGoNegative, manualCorrection: true }),
    ).toBeNull();
    expect(
      validatePointsAdjustment({
        ...wouldGoNegative,
        manualCorrection: true,
        canManuallyCorrect: false,
      }),
    ).toBe("manualCorrectionForbidden");
    expect(
      validatePointsAdjustment({
        balance: 10,
        delta: -3,
        manualCorrection: false,
        canManuallyCorrect: false,
      }),
    ).toBeNull();
    expect(
      validatePointsAdjustment({
        ...wouldGoNegative,
        delta: 0,
      }),
    ).toBe("invalidPoints");
  });
});

describe("balance calculation", () => {
  it("adds the delta and detects overflow", () => {
    expect(calculatePointsBalance(10, -3)).toBe(7);
    expect(calculatePointsBalance(4, 5)).toBe(9);
    expect(calculatePointsBalance(0, -1)).toBe(-1);
    expect(calculatePointsBalance(Number.MAX_SAFE_INTEGER, 1)).toBeNull();
    expect(calculatePointsBalance(10, 1.5)).toBeNull();
  });
});

const customers: CustomerView[] = [
  {
    id: "1",
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "+16135550123",
    notes: null,
    loyaltyPoints: 4,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "2",
    name: "José Bédard",
    email: "jose@example.com",
    phone: "4505550199",
    notes: null,
    loyaltyPoints: 0,
    createdAt: "2026-01-02T00:00:00.000Z",
  },
  {
    id: "3",
    name: "Walk-in",
    email: null,
    phone: null,
    notes: null,
    loyaltyPoints: 0,
    createdAt: "2026-01-03T00:00:00.000Z",
  },
];

describe("customer search filtering", () => {
  it("matches name, email, and phone digits case-insensitively", () => {
    expect(filterCustomers(customers, "ADA").map((customer) => customer.id)).toEqual([
      "1",
    ]);
    expect(
      filterCustomers(customers, "613 555").map((customer) => customer.id),
    ).toEqual(["1"]);
    expect(
      filterCustomers(customers, "450-555").map((customer) => customer.id),
    ).toEqual(["2"]);
    expect(
      filterCustomers(customers, "Bedard").map((customer) => customer.id),
    ).toEqual(["2"]);
    expect(customerMatchesSearch(customers[2]!, "walk")).toBe(true);
  });

  it("returns everyone for a blank query and nobody for no match", () => {
    expect(filterCustomers(customers, "   ")).toHaveLength(3);
    expect(filterCustomers(customers, "nobody@example.com")).toEqual([]);
  });
});

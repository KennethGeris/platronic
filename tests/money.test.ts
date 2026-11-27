import { describe, expect, it } from "vitest";
import {
  centsToInput,
  formatCurrency,
  parseAmountToCents,
} from "@/lib/money";

describe("parseAmountToCents", () => {
  it("parses whole and decimal amounts", () => {
    expect(parseAmountToCents("12")).toBe(1200);
    expect(parseAmountToCents("12.5")).toBe(1250);
    expect(parseAmountToCents("12.50")).toBe(1250);
    expect(parseAmountToCents("12,50")).toBe(1250);
    expect(parseAmountToCents(" 8 ")).toBe(800);
  });

  it("rejects invalid values", () => {
    expect(parseAmountToCents("")).toBeNull();
    expect(parseAmountToCents("-1")).toBeNull();
    expect(parseAmountToCents("1.234")).toBeNull();
    expect(parseAmountToCents("abc")).toBeNull();
    expect(parseAmountToCents("1.2.3")).toBeNull();
  });
});

describe("centsToInput", () => {
  it("renders two decimal places", () => {
    expect(centsToInput(1250)).toBe("12.50");
    expect(centsToInput(800)).toBe("8.00");
    expect(centsToInput(0)).toBe("0.00");
  });
});

describe("formatCurrency", () => {
  it("formats cents as a CAD amount", () => {
    const formatted = formatCurrency(1234, "en-CA");
    expect(formatted).toContain("12.34");
  });

  it("formats French Canadian amounts", () => {
    const formatted = formatCurrency(1234, "fr-CA");
    expect(formatted).toContain("12,34");
  });
});

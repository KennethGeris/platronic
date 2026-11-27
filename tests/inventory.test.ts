import { describe, expect, it } from "vitest";
import { inventoryItemSchema, parseQuantity } from "@/lib/inventory/schemas";
import { isLowStock } from "@/lib/inventory/stock";

describe("parseQuantity", () => {
  it("parses whole and decimal quantities", () => {
    expect(parseQuantity("12")).toBe(12);
    expect(parseQuantity("12.5")).toBe(12.5);
    expect(parseQuantity("12,50")).toBe(12.5);
    expect(parseQuantity(" 8 ")).toBe(8);
    expect(parseQuantity(3.25)).toBe(3.25);
  });

  it("rejects invalid quantities", () => {
    expect(parseQuantity("")).toBeNull();
    expect(parseQuantity("-1")).toBeNull();
    expect(parseQuantity("1.234")).toBeNull();
    expect(parseQuantity("abc")).toBeNull();
  });
});

describe("inventoryItemSchema", () => {
  it("accepts a decimal quantity and defaults the unit", () => {
    const parsed = inventoryItemSchema.safeParse({
      name: "  Chicken  ",
      quantity: "12,5",
      lowStockThreshold: "4",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      name: "Chicken",
      unit: "unit",
      quantity: 12.5,
      lowStockThreshold: 4,
    });
  });

  it("rejects a missing name", () => {
    expect(
      inventoryItemSchema.safeParse({
        name: "",
        quantity: "1",
        lowStockThreshold: "0",
      }).success,
    ).toBe(false);
  });
});

describe("isLowStock", () => {
  it("treats the threshold as inclusive", () => {
    expect(isLowStock(4, 4)).toBe(true);
    expect(isLowStock(3.5, 4)).toBe(true);
    expect(isLowStock(4.01, 4)).toBe(false);
  });
});

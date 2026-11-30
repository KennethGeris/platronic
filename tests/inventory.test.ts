import { describe, expect, it } from "vitest";
import { formatInventoryMeasurement } from "@/lib/inventory/format";
import {
  inventoryFormValues,
  inventoryItemSchema,
  parseQuantity,
} from "@/lib/inventory/schemas";
import {
  INVENTORY_STATUS_FILTERS,
  inventoryStockStatus,
  isLowStock,
  isOutOfStock,
} from "@/lib/inventory/stock";
import { INVENTORY_UNITS, isInventoryUnit } from "@/lib/inventory/units";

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

  it("rejects a numeric-only unit", () => {
    expect(
      inventoryItemSchema.safeParse({
        name: "Chicken",
        unit: "0.5",
        quantity: "30",
        lowStockThreshold: "5",
      }).success,
    ).toBe(false);
  });
});

describe("inventory units", () => {
  it("offers common measurement units for the unit dropdown", () => {
    for (const unit of ["unit", "each", "kg", "g", "lb", "oz", "L", "mL", "cup"]) {
      expect(INVENTORY_UNITS).toContain(unit);
    }
  });

  it("recognizes known units but not custom labels", () => {
    expect(isInventoryUnit("kg")).toBe(true);
    expect(isInventoryUnit("0.5 kg")).toBe(false);
  });
});

describe("inventoryFormValues", () => {
  it("keeps raw invalid input instead of normalizing it", () => {
    const data = new FormData();
    data.set("name", "  Chicken  ");
    data.set("unit", "kg");
    data.set("quantity", "12,5");
    data.set("lowStockThreshold", "not-a-number");

    expect(inventoryFormValues(data)).toEqual({
      name: "  Chicken  ",
      unit: "kg",
      quantity: "12,5",
      lowStockThreshold: "not-a-number",
    });
  });

  it("uses form defaults for missing fields", () => {
    expect(inventoryFormValues(new FormData())).toEqual({
      name: "",
      unit: "unit",
      quantity: "0",
      lowStockThreshold: "0",
    });
  });
});

describe("formatInventoryMeasurement", () => {
  it("renders a normal unit after the quantity", () => {
    expect(formatInventoryMeasurement(30, "kg", "en-CA")).toBe("30 kg");
  });

  it("renders a numeric-only unit as an explicit pack size", () => {
    expect(formatInventoryMeasurement(30, "0.5", "en-CA")).toBe("30 × 0.5");
    expect(formatInventoryMeasurement(5, "0.5 kg", "en-CA")).toBe(
      "5 × 0.5 kg",
    );
    expect(formatInventoryMeasurement(5, "kg 0.5", "en-CA")).toBe(
      "5 kg × 0.5",
    );
  });
});

describe("isLowStock", () => {
  it("treats the threshold as inclusive", () => {
    expect(isLowStock(4, 4)).toBe(true);
    expect(isLowStock(3.5, 4)).toBe(true);
    expect(isLowStock(4.01, 4)).toBe(false);
  });
});

describe("inventory stock status", () => {
  it("treats zero quantity as out of stock, separate from low stock", () => {
    expect(isOutOfStock(0)).toBe(true);
    expect(isOutOfStock(-1)).toBe(true);
    expect(isOutOfStock(0.01)).toBe(false);
  });

  it("classifies statuses exclusively for filtering and badges", () => {
    expect(inventoryStockStatus(0, 5)).toBe("outOfStock");
    expect(inventoryStockStatus(0, 0)).toBe("outOfStock");
    expect(inventoryStockStatus(3, 5)).toBe("lowStock");
    expect(inventoryStockStatus(5, 5)).toBe("lowStock");
    expect(inventoryStockStatus(5.01, 5)).toBe("inStock");
  });

  it("exposes filters for all statuses", () => {
    expect(INVENTORY_STATUS_FILTERS).toEqual([
      "all",
      "inStock",
      "lowStock",
      "outOfStock",
    ]);
  });
});

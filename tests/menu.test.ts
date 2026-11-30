import { describe, expect, it } from "vitest";
import {
  categorySchema,
  ingredientLinkSchema,
  menuFormValues,
  menuItemSchema,
  menuModifierFormValues,
  modifierSchema,
} from "@/lib/menu/schemas";

const itemInput = {
  categoryId: "",
  nameEn: "Poutine",
  nameFr: "Poutine",
  descriptionEn: "Gravy and cheese curds",
  descriptionFr: "Sauce et fromage en grains",
  price: "12.50",
  priceCents: "12.50",
  taxRateBps: "5",
  sortOrder: "2",
  isAvailable: true,
};

describe("categorySchema", () => {
  it("trims names and defaults the sort order", () => {
    const parsed = categorySchema.safeParse({
      nameEn: "  Mains  ",
      nameFr: "  Plats  ",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      nameEn: "Mains",
      nameFr: "Plats",
      sortOrder: 0,
    });
  });

  it("rejects an empty English name", () => {
    expect(
      categorySchema.safeParse({ nameEn: "", nameFr: "Plats" }).success,
    ).toBe(false);
  });

  it("uses the English name when the French name is blank", () => {
    const parsed = categorySchema.safeParse({
      nameEn: "  Mains  ",
      nameFr: "",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.nameFr).toBe("Mains");
  });
});

describe("menuItemSchema", () => {
  it("parses prices into cents and normalizes an empty category", () => {
    const parsed = menuItemSchema.safeParse(itemInput);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      categoryId: null,
      priceCents: 1250,
      taxRateBps: 500,
      sortOrder: 2,
      isAvailable: true,
    });
  });

  it("accepts a comma decimal separator", () => {
    const parsed = menuItemSchema.safeParse({
      ...itemInput,
      priceCents: "8,25",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.priceCents).toBe(825);
  });

  it("leaves the tax override empty so the restaurant default applies", () => {
    const parsed = menuItemSchema.safeParse({
      ...itemInput,
      taxRateBps: "",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.taxRateBps).toBeNull();
  });

  it("rejects tax overrides above 30%", () => {
    expect(
      menuItemSchema.safeParse({
        ...itemInput,
        taxRateBps: "30.01",
      }).success,
    ).toBe(false);
  });

  it("uses English name and description when the French fields are blank", () => {
    const parsed = menuItemSchema.safeParse({
      ...itemInput,
      nameFr: "",
      descriptionFr: "",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.nameFr).toBe("Poutine");
    expect(parsed.data.descriptionFr).toBe("Gravy and cheese curds");
  });

  it("rejects invalid category ids and prices", () => {
    expect(
      menuItemSchema.safeParse({
        ...itemInput,
        categoryId: "not-a-uuid",
      }).success,
    ).toBe(false);
    expect(
      menuItemSchema.safeParse({ ...itemInput, priceCents: "-1" }).success,
    ).toBe(false);
  });
});

describe("menu form values", () => {
  it("keeps raw item input so a failed save does not erase the draft", () => {
    const data = new FormData();
    data.set("nameEn", "  Poutine  ");
    data.set("nameFr", "");
    data.set("descriptionEn", "Gravy and cheese curds");
    data.set("price", "12,50");
    data.set("taxRatePercent", "5.001");
    data.set("sortOrder", "2");
    data.set("categoryId", "");
    data.set("isAvailable", "on");

    expect(menuFormValues(data)).toEqual({
      nameEn: "  Poutine  ",
      nameFr: "",
      descriptionEn: "Gravy and cheese curds",
      descriptionFr: "",
      price: "12,50",
      taxRatePercent: "5.001",
      sortOrder: "2",
      categoryId: "",
      isAvailable: true,
    });
  });

  it("keeps raw modifier input and an unchecked default flag", () => {
    const data = new FormData();
    data.set("nameEn", "Extra cheese");
    data.set("priceDelta", "1.50");
    data.set("removeDelta", "-1,50");

    expect(menuModifierFormValues(data)).toEqual({
      nameEn: "Extra cheese",
      nameFr: "",
      priceDelta: "1.50",
      removeDelta: "-1,50",
      isDefault: false,
    });
  });
});

describe("modifierSchema", () => {
  const addOnInput = {
    nameEn: "Extra cheese",
    nameFr: "",
    priceDeltaCents: "1.50",
    removeDeltaCents: "0",
    isDefault: false,
  };

  it("uses the English name when the French name is blank", () => {
    const parsed = modifierSchema.safeParse(addOnInput);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.nameFr).toBe("Extra cheese");
    expect(parsed.data).toMatchObject({
      priceDeltaCents: 150,
      removeDeltaCents: 0,
      isDefault: false,
    });
  });

  it("treats a default-on modifier as included until removed", () => {
    const parsed = modifierSchema.safeParse({
      ...addOnInput,
      priceDeltaCents: "2.00",
      removeDeltaCents: "-1.50",
      isDefault: true,
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      priceDeltaCents: 0,
      removeDeltaCents: -150,
      isDefault: true,
    });
  });

  it("rejects a positive removal price for a default-on modifier", () => {
    expect(
      modifierSchema.safeParse({
        ...addOnInput,
        removeDeltaCents: "1.50",
        isDefault: true,
      }).success,
    ).toBe(false);
  });
});

describe("ingredientLinkSchema", () => {
  const valid = {
    parentId: "11111111-1111-4111-8111-111111111111",
    inventoryItemId: "22222222-2222-4222-8222-222222222222",
    quantityRequired: "1.5",
    isCore: true,
  };

  it("parses a positive two-decimal required quantity", () => {
    const parsed = ingredientLinkSchema.safeParse(valid);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.quantityRequired).toBe(1.5);
    expect(parsed.data.isCore).toBe(true);
  });

  it("rejects zero, negative, blank, or over-precise quantities", () => {
    for (const quantityRequired of ["0", "-1", "", "1.005", "abc"]) {
      expect(
        ingredientLinkSchema.safeParse({ ...valid, quantityRequired }).success,
      ).toBe(false);
    }
  });

  it("requires uuid parent and inventory ids", () => {
    expect(
      ingredientLinkSchema.safeParse({ ...valid, parentId: "nope" }).success,
    ).toBe(false);
    expect(
      ingredientLinkSchema.safeParse({ ...valid, inventoryItemId: "" }).success,
    ).toBe(false);
  });
});

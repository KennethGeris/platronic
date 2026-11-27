import { describe, expect, it } from "vitest";
import { categorySchema, menuItemSchema } from "@/lib/menu/schemas";

const itemInput = {
  categoryId: "",
  nameEn: "Poutine",
  nameFr: "Poutine",
  descriptionEn: "Gravy and cheese curds",
  descriptionFr: "Sauce et fromage en grains",
  price: "12.50",
  priceCents: "12.50",
  taxRateBps: "500",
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

  it("rejects an empty localized name", () => {
    expect(
      categorySchema.safeParse({ nameEn: "", nameFr: "Plats" }).success,
    ).toBe(false);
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

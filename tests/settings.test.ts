import { describe, expect, it } from "vitest";
import {
  settingsFormValues,
  settingsSchema,
} from "@/lib/settings/schemas";

const baseInput = {
  name: "Demo Bistro",
  slug: "Demo Bistro!",
  timezone: "America/Toronto",
  defaultLocale: "en",
  address: "",
  phone: "",
  isPublished: true,
  currency: "CAD",
  defaultTaxRateBps: "5",
};

describe("settingsSchema", () => {
  it("normalizes the slug and applies optional field defaults", () => {
    const parsed = settingsSchema.safeParse(baseInput);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      slug: "demo-bistro",
      address: "",
      phone: "",
      isPublished: true,
      defaultTaxRateBps: 500,
    });
  });

  it("accepts French as the default locale", () => {
    const parsed = settingsSchema.safeParse({
      ...baseInput,
      defaultLocale: "fr",
    });

    expect(parsed.success).toBe(true);
  });

  it("rejects unsupported timezones and currencies", () => {
    expect(
      settingsSchema.safeParse({
        ...baseInput,
        timezone: "America/New_York",
      }).success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({ ...baseInput, currency: "USD" }).success,
    ).toBe(false);
  });

  it("converts decimal tax percentages to basis points", () => {
    const parsed = settingsSchema.safeParse({
      ...baseInput,
      defaultTaxRateBps: "8.25",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.defaultTaxRateBps).toBe(825);
  });

  it("rejects tax rates outside 0–30%", () => {
    expect(
      settingsSchema.safeParse({
        ...baseInput,
        defaultTaxRateBps: "30.01",
      }).success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({
        ...baseInput,
        defaultTaxRateBps: "-1",
      }).success,
    ).toBe(false);
  });
});

describe("settingsFormValues", () => {
  it("keeps raw text and treats an absent checkbox as unchecked", () => {
    const data = new FormData();
    data.set("name", "Bistro 192");
    data.set("slug", "Bad Slug!");
    data.set("timezone", "America/New_York");
    data.set("defaultLocale", "fr");
    data.set("address", "12 King St");
    data.set("phone", "555-0100");
    data.set("defaultTaxRatePercent", "8.25");

    expect(settingsFormValues(data)).toEqual({
      name: "Bistro 192",
      slug: "Bad Slug!",
      timezone: "America/New_York",
      defaultLocale: "fr",
      address: "12 King St",
      phone: "555-0100",
      isPublished: false,
      defaultTaxRatePercent: "8.25",
    });
  });

  it("defaults a missing tax rate to the form's 5% default", () => {
    const data = new FormData();
    data.set("isPublished", "on");

    expect(settingsFormValues(data)).toMatchObject({
      isPublished: true,
      defaultTaxRatePercent: "5",
    });
  });
});

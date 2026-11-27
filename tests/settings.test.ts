import { describe, expect, it } from "vitest";
import { settingsSchema } from "@/lib/settings/schemas";

const baseInput = {
  name: "Demo Bistro",
  slug: "Demo Bistro!",
  timezone: "America/Toronto",
  defaultLocale: "en",
  address: "",
  phone: "",
  isPublished: true,
  currency: "CAD",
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
});

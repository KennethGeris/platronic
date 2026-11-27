import { describe, expect, it } from "vitest";
import { slugify, withSlugSuffix } from "@/lib/slug";

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("Chez Marie!")).toBe("chez-marie");
    expect(slugify("The  Blue   Door")).toBe("the-blue-door");
  });

  it("strips accents", () => {
    expect(slugify("Café Été")).toBe("cafe-ete");
    expect(slugify("Boulangerie Québec")).toBe("boulangerie-quebec");
  });

  it("falls back when there is nothing usable", () => {
    expect(slugify("!!!")).toBe("restaurant");
    expect(slugify("")).toBe("restaurant");
  });

  it("limits length", () => {
    expect(slugify("a".repeat(80)).length).toBeLessThanOrEqual(48);
  });
});

describe("withSlugSuffix", () => {
  it("appends a clean suffix", () => {
    expect(withSlugSuffix("demo", "AB12CD")).toBe("demo-ab12cd");
  });

  it("strips unsafe suffix characters", () => {
    expect(withSlugSuffix("demo", "../x!")).toBe("demo-x");
  });
});

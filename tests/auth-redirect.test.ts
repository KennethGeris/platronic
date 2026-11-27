import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/redirect";

const origin = "https://platoric.example";

describe("safeNextPath", () => {
  it("keeps ordinary relative paths", () => {
    expect(safeNextPath("/orders", origin)).toBe("/orders");
    expect(safeNextPath("/orders?range=7d#top", origin)).toBe(
      "/orders?range=7d#top",
    );
  });

  it("defaults when the value is missing", () => {
    expect(safeNextPath(null, origin)).toBe("/dashboard");
    expect(safeNextPath("", origin)).toBe("/dashboard");
  });

  it("rejects absolute and protocol-relative URLs", () => {
    expect(safeNextPath("https://evil.example", origin)).toBe("/dashboard");
    expect(safeNextPath("//evil.example/", origin)).toBe("/dashboard");
  });

  it("neutralizes origin-concatenation tricks", () => {
    expect(safeNextPath("@evil.example/", origin)).toBe("/@evil.example/");
    expect(safeNextPath("/\\evil.example/", origin)).toBe("/dashboard");
  });
});

import { describe, expect, it } from "vitest";
import { resolveAppOrigin } from "@/lib/app-url";

describe("resolveAppOrigin", () => {
  it("prefers a configured canonical origin", () => {
    expect(
      resolveAppOrigin({
        configured: "https://platoric.example/",
        requestOrigin: "https://attacker.example",
      }),
    ).toBe("https://platoric.example");
  });

  it("refuses request-derived origins in production", () => {
    expect(
      resolveAppOrigin({
        requestOrigin: "https://attacker.example",
        requireConfigured: true,
      }),
    ).toBeNull();
  });

  it("allows request-derived origins only for local development", () => {
    expect(
      resolveAppOrigin({ requestOrigin: "http://localhost:3000" }),
    ).toBe("http://localhost:3000");
    expect(
      resolveAppOrigin({ host: "localhost:3000", proto: "http" }),
    ).toBe("http://localhost:3000");
  });

  it("rejects malformed hosts", () => {
    expect(
      resolveAppOrigin({ host: "localhost:3000, evil.example", proto: "http" }),
    ).toBeNull();
    expect(resolveAppOrigin({ configured: "javascript:alert(1)" })).toBeNull();
  });
});

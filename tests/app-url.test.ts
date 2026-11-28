import { describe, expect, it } from "vitest";
import { resolveAppOrigin } from "@/lib/app-url";

describe("resolveAppOrigin", () => {
  it("prefers a configured canonical origin in production", () => {
    expect(
      resolveAppOrigin({
        configured: "https://platoric.example/",
        requestOrigin: "https://attacker.example",
        requireConfigured: true,
      }),
    ).toBe("https://platoric.example");
  });

  it("prefers the current request origin in development", () => {
    expect(
      resolveAppOrigin({
        configured: "http://localhost:3000",
        requestOrigin: "http://localhost:3001",
      }),
    ).toBe("http://localhost:3001");
    expect(
      resolveAppOrigin({
        configured: "http://localhost:3000",
        host: "localhost:3001",
        proto: "http",
      }),
    ).toBe("http://localhost:3001");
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

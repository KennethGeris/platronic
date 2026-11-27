import { describe, expect, it } from "vitest";
import {
  getPortalHost,
  isPortalHost,
  isPublicPortalPath,
  normalizeHostname,
} from "@/lib/portal";

describe("normalizeHostname", () => {
  it("accepts URLs, hostnames, ports, and trailing dots", () => {
    expect(normalizeHostname("https://app.example.com/path")).toBe(
      "app.example.com",
    );
    expect(normalizeHostname("localhost:3000")).toBe("localhost");
    expect(normalizeHostname("APP.EXAMPLE.CA.")).toBe("app.example.ca");
  });

  it("rejects non-HTTP protocols and malformed hosts", () => {
    expect(normalizeHostname("ftp://app.example.com")).toBeNull();
    expect(normalizeHostname("javascript:alert(1)")).toBeNull();
    expect(normalizeHostname("  ")).toBeNull();
  });
});

describe("getPortalHost", () => {
  it("prefers PORTAL_URL over the hostname fallback", () => {
    expect(
      getPortalHost({
        url: "https://app.example.com/",
        host: "public.example.com",
      }),
    ).toBe("app.example.com");
  });

  it("uses PORTAL_HOST when no URL is configured", () => {
    expect(getPortalHost({ host: "app.example.com" })).toBe("app.example.com");
  });
});

describe("isPortalHost", () => {
  it("allows every host when no portal host is configured", () => {
    expect(isPortalHost({ hostname: "localhost", portalHost: null })).toBe(
      true,
    );
  });

  it("matches only the configured host, case-insensitively", () => {
    const portalHost = "app.example.com";
    expect(isPortalHost({ hostname: "APP.EXAMPLE.COM", portalHost })).toBe(
      true,
    );
    expect(
      isPortalHost({ hostname: "evil.app.example.com", portalHost }),
    ).toBe(false);
    expect(isPortalHost({ hostname: "example.com", portalHost })).toBe(false);
  });
});

describe("isPublicPortalPath", () => {
  it("keeps promotion, QR, and static routes public", () => {
    expect(isPublicPortalPath("/")).toBe(true);
    expect(isPublicPortalPath("/offline")).toBe(true);
    expect(isPublicPortalPath("/r/demo/t1")).toBe(true);
    expect(isPublicPortalPath("/api/public/orders")).toBe(true);
    expect(isPublicPortalPath("/manifest.webmanifest")).toBe(true);
  });

  it("treats staff and owner routes as portal-only", () => {
    expect(isPublicPortalPath("/login")).toBe(false);
    expect(isPublicPortalPath("/signup")).toBe(false);
    expect(isPublicPortalPath("/dashboard")).toBe(false);
    expect(isPublicPortalPath("/api/pos/orders")).toBe(false);
  });
});

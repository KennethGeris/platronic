import { afterEach, describe, expect, it } from "vitest";
import {
  isSameOrigin,
  isTrustedHost,
  requestIpFromHeaders,
  requestProtocol,
  trustProxyHeaders,
} from "@/lib/orders/public-request";

const originalNodeEnv = process.env.NODE_ENV;
const originalTrustProxy = process.env.TRUST_PROXY_HEADERS;
const originalTrustedHosts = process.env.TRUSTED_HOSTS;

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

function setEnv(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

afterEach(() => {
  setEnv("NODE_ENV", originalNodeEnv);
  setEnv("TRUST_PROXY_HEADERS", originalTrustProxy);
  setEnv("TRUSTED_HOSTS", originalTrustedHosts);
});

describe("trustProxyHeaders", () => {
  it("trusts proxy headers in development by default", () => {
    setEnv("NODE_ENV", "development");
    setEnv("TRUST_PROXY_HEADERS", undefined);
    expect(trustProxyHeaders()).toBe(true);
  });

  it("fails closed in production unless explicitly opted in", () => {
    setEnv("NODE_ENV", "production");
    setEnv("TRUST_PROXY_HEADERS", undefined);
    expect(trustProxyHeaders()).toBe(false);

    setEnv("TRUST_PROXY_HEADERS", "1");
    expect(trustProxyHeaders()).toBe(true);
  });
});

describe("requestIpFromHeaders", () => {
  it("prefers the proxy-written real IP", () => {
    expect(
      requestIpFromHeaders(
        headers({
          "x-real-ip": "203.0.113.9",
          "x-forwarded-for": "198.51.100.1, 203.0.113.9",
        }),
        true,
      ),
    ).toBe("203.0.113.9");
  });

  it("uses the nearest trusted forwarded hop, not the client-supplied value", () => {
    expect(
      requestIpFromHeaders(
        headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9" }),
        true,
      ),
    ).toBe("203.0.113.9");
  });

  it("ignores spoofable headers when proxies are not trusted", () => {
    expect(
      requestIpFromHeaders(
        headers({ "x-real-ip": "203.0.113.9" }),
        false,
      ),
    ).toBe("unknown");
  });

  it("falls back to unknown", () => {
    expect(requestIpFromHeaders(headers({}), true)).toBe("unknown");
  });
});

describe("requestProtocol", () => {
  const request = (requestHeaders: Headers) => ({
    headers: requestHeaders,
    nextUrl: { protocol: "https:" },
  });

  it("uses the trusted forwarded protocol", () => {
    expect(
      requestProtocol(
        request(headers({ "x-forwarded-proto": "https,http" })),
        true,
      ),
    ).toBe("https");
  });

  it("ignores the forwarded protocol when proxies are not trusted", () => {
    expect(
      requestProtocol(
        request(headers({ "x-forwarded-proto": "http" })),
        false,
      ),
    ).toBe("https");
  });
});

describe("isSameOrigin", () => {
  it("accepts a matching origin and rejects missing or foreign origins", () => {
    expect(isSameOrigin("https://platoric.example", "platoric.example")).toBe(
      true,
    );
    expect(isSameOrigin(null, "platoric.example")).toBe(false);
    expect(isSameOrigin("https://evil.example", "platoric.example")).toBe(
      false,
    );
    expect(isSameOrigin("not a url", "platoric.example")).toBe(false);
  });

  it("checks the scheme when one is supplied", () => {
    expect(
      isSameOrigin("http://platoric.example", "platoric.example", "https"),
    ).toBe(false);
    expect(
      isSameOrigin("https://platoric.example", "platoric.example", "https:"),
    ).toBe(true);
  });
});

describe("isTrustedHost", () => {
  it("accepts any host when no allowlist is configured", () => {
    expect(isTrustedHost("anything.example", "")).toBe(true);
  });

  it("accepts only listed hosts, case-insensitively", () => {
    const configured = "platoric.example, app.platoric.example";
    expect(isTrustedHost("APP.PLATORIC.EXAMPLE", configured)).toBe(true);
    expect(isTrustedHost("evil.example", configured)).toBe(false);
  });
});

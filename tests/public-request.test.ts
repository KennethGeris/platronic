import { describe, expect, it } from "vitest";
import {
  isSameOrigin,
  requestIpFromHeaders,
} from "@/lib/orders/public-request";

function headers(values: Record<string, string>): Headers {
  return new Headers(values);
}

describe("requestIpFromHeaders", () => {
  it("prefers the proxy-written real IP", () => {
    expect(
      requestIpFromHeaders(
        headers({
          "x-real-ip": "203.0.113.9",
          "x-forwarded-for": "198.51.100.1, 203.0.113.9",
        }),
      ),
    ).toBe("203.0.113.9");
  });

  it("uses the nearest trusted forwarded hop, not the client-supplied value", () => {
    expect(
      requestIpFromHeaders(
        headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9" }),
      ),
    ).toBe("203.0.113.9");
  });

  it("falls back to unknown", () => {
    expect(requestIpFromHeaders(headers({}))).toBe("unknown");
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
});

import { describe, expect, it } from "vitest";
import { isSignedOutAuthError, mapAuthError } from "@/lib/auth/errors";

describe("mapAuthError", () => {
  it("surfaces Supabase email rate limiting", () => {
    expect(mapAuthError("email rate limit exceeded")).toBe("rateLimited");
    expect(mapAuthError("Too many requests. Try again later.")).toBe(
      "rateLimited",
    );
  });

  it("distinguishes duplicate accounts and bad credentials", () => {
    expect(mapAuthError("User already registered")).toBe("emailTaken");
    expect(mapAuthError("Invalid login credentials")).toBe(
      "invalidCredentials",
    );
  });

  it("falls back to a neutral error", () => {
    expect(mapAuthError("Unexpected upstream failure")).toBe("genericError");
  });
});

describe("isSignedOutAuthError", () => {
  it("recognizes Supabase session and invalid-session errors", () => {
    expect(
      isSignedOutAuthError(
        Object.assign(new Error("missing"), {
          __isAuthError: true,
          name: "AuthSessionMissingError",
          status: 400,
        }),
      ),
    ).toBe(true);
    expect(
      isSignedOutAuthError(
        Object.assign(new Error("bad jwt"), {
          __isAuthError: true,
          name: "AuthApiError",
          status: 401,
        }),
      ),
    ).toBe(true);
  });

  it("treats outages and rate limits as operational", () => {
    expect(
      isSignedOutAuthError(
        Object.assign(new Error("down"), {
          __isAuthError: true,
          name: "AuthApiError",
          status: 500,
        }),
      ),
    ).toBe(false);
    expect(
      isSignedOutAuthError(
        Object.assign(new Error("slow down"), {
          __isAuthError: true,
          name: "AuthApiError",
          status: 429,
        }),
      ),
    ).toBe(false);
  });

  it("ignores non-Supabase errors with a similar status", () => {
    expect(
      isSignedOutAuthError(Object.assign(new Error("nope"), { status: 401 })),
    ).toBe(false);
    expect(isSignedOutAuthError(null)).toBe(false);
  });
});

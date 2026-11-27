import { describe, expect, it } from "vitest";
import { mapAuthError } from "@/lib/auth/errors";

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

import { describe, expect, it } from "vitest";
import {
  inviteTokenFromPath,
  safeAuthRedirectPath,
  safeNextPath,
} from "@/lib/auth/redirect";

const origin = "https://platoric.example";
const token = "a".repeat(48);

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

describe("safeAuthRedirectPath", () => {
  it("allows return paths from auth forms", () => {
    expect(safeAuthRedirectPath(`/invite/${token}`)).toBe(`/invite/${token}`);
    expect(safeAuthRedirectPath("/orders?range=7d")).toBe("/orders?range=7d");
  });

  it("rejects external and looping destinations", () => {
    expect(safeAuthRedirectPath("https://evil.example")).toBe("/dashboard");
    expect(safeAuthRedirectPath("//evil.example/")).toBe("/dashboard");
    expect(safeAuthRedirectPath("/login?next=%2Forders")).toBe("/dashboard");
    expect(safeAuthRedirectPath(["/signup", "/orders"])).toBe("/dashboard");
  });
});

describe("inviteTokenFromPath", () => {
  it("extracts a well-formed token", () => {
    expect(inviteTokenFromPath(`/invite/${token}`)).toBe(token);
    expect(inviteTokenFromPath(`/invite/${token}?email=test@example.com`)).toBe(
      token,
    );
  });

  it("ignores unrelated or malformed paths", () => {
    expect(inviteTokenFromPath("/dashboard")).toBeNull();
    expect(inviteTokenFromPath("/invite/short")).toBeNull();
    expect(inviteTokenFromPath(`https://evil.example/invite/${token}`)).toBeNull();
  });
});

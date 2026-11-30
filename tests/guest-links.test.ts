import { describe, expect, it } from "vitest";
import { guestOrderHref } from "@/lib/bookings/links";

describe("guestOrderHref", () => {
  it("links to the table QR menu when a valid token is supplied", () => {
    expect(guestOrderHref("ken's diner", "abc123")).toBe(
      "/r/ken's%20diner/abc123",
    );
  });

  it("links to online takeout ordering when no table token is present", () => {
    expect(guestOrderHref("ken-s-diner", null)).toBe(
      "/r/ken-s-diner/order",
    );
  });
});

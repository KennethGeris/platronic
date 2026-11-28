import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import fr from "@/messages/fr.json";
import { BOOKING_ERROR_CODES } from "@/lib/bookings/schemas";

function keyPaths(value: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return child && typeof child === "object"
      ? keyPaths(child as Record<string, unknown>, path)
      : [path];
  });
}

describe("message catalogs", () => {
  it("has the same keys in English and French", () => {
    expect(keyPaths(fr).sort()).toEqual(keyPaths(en).sort());
  });

  it("has order error copy for every runtime key", () => {
    for (const key of [
      "invalidInput",
      "forbidden",
      "invalidTable",
      "tableRequired",
      "tableNotOccupied",
      "invalidItem",
      "invalidStatus",
      "upstream",
      "generic",
    ] as const) {
      expect(en.orderAdmin.errors).toHaveProperty(key);
      expect(fr.orderAdmin.errors).toHaveProperty(key);
    }
    for (const key of [
      "forbidden",
      "invalidInput",
      "invalidTable",
      "tableNotOccupied",
      "invalidItem",
      "rateLimited",
      "conflict",
      "upstream",
      "generic",
    ] as const) {
      expect(en.qr.errors).toHaveProperty(key);
      expect(fr.qr.errors).toHaveProperty(key);
    }
  });

  it("has guest booking copy for every runtime key", () => {
    for (const code of BOOKING_ERROR_CODES) {
      expect(en.booking.errors).toHaveProperty(code);
      expect(fr.booking.errors).toHaveProperty(code);
    }
    for (const key of [
      "today",
      "tomorrow",
      "loadError",
      "noSlots",
      "closed",
      "closedBody",
      "closedBodyWithReason",
    ] as const) {
      expect(en.booking).toHaveProperty(key);
      expect(fr.booking).toHaveProperty(key);
    }
    for (const key of ["todayHours", "closedToday", "viewOnMap"] as const) {
      expect(en.guestInfo).toHaveProperty(key);
      expect(fr.guestInfo).toHaveProperty(key);
    }
  });
});

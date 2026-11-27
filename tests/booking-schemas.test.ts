import { describe, expect, it } from "vitest";
import {
  bookingAvailabilityQuerySchema,
  bookingAvailabilitySchema,
  bookingTimeSchema,
  createBookingResultSchema,
  isValidBookingDate,
  publicBookingSchema,
} from "@/lib/bookings/schemas";

const requestId = "11111111-1111-4111-8111-111111111111";

describe("public booking schemas", () => {
  it("accepts real calendar dates only", () => {
    expect(isValidBookingDate("2026-02-28")).toBe(true);
    expect(isValidBookingDate("2028-02-29")).toBe(true);
    expect(isValidBookingDate("2026-02-30")).toBe(false);
    expect(isValidBookingDate("2026-2-08")).toBe(false);
    expect(isValidBookingDate("not-a-date")).toBe(false);
  });

  it("coerces availability query values", () => {
    expect(
      bookingAvailabilityQuerySchema.parse({
        slug: "demo-bistro",
        date: "2026-11-28",
        party: "4",
      }),
    ).toEqual({ slug: "demo-bistro", date: "2026-11-28", party: 4 });
  });

  it("rejects unsafe slugs, party sizes, and non-30-minute times", () => {
    expect(() =>
      bookingAvailabilityQuerySchema.parse({
        slug: "Bad Slug",
        date: "2026-11-28",
        party: "2",
      }),
    ).toThrow();
    expect(() =>
      bookingAvailabilityQuerySchema.parse({
        slug: "demo-bistro",
        date: "2026-11-28",
        party: "21",
      }),
    ).toThrow();
    expect(() => bookingTimeSchema.parse("10:15")).toThrow();
    expect(() => bookingTimeSchema.parse("24:00")).toThrow();
    expect(bookingTimeSchema.parse("21:30")).toBe("21:30");
  });

  it("trims guest details and defaults optional notes", () => {
    const parsed = publicBookingSchema.parse({
      requestId,
      slug: "demo-bistro",
      date: "2026-11-28",
      party: "2",
      time: "18:30",
      customerName: "  Ada Lovelace  ",
      customerPhone: "  555-0100  ",
      notes: "   ",
    });

    expect(parsed).toMatchObject({
      slug: "demo-bistro",
      date: "2026-11-28",
      party: 2,
      time: "18:30",
      customerName: "Ada Lovelace",
      customerPhone: "555-0100",
      notes: "",
    });
  });

  it("validates server responses at the public boundary", () => {
    const availability = bookingAvailabilitySchema.parse({
      ok: true,
      date: "2026-11-28",
      timezone: "America/Toronto",
      slots: [{ time: "18:30", available: false }],
    });
    expect(availability.slots[0]).toEqual({
      time: "18:30",
      available: false,
    });
    expect(availability.isClosed).toBe(false);
    expect(availability.hours).toEqual([]);

    const closed = bookingAvailabilitySchema.parse({
      ok: true,
      date: "2026-11-28",
      timezone: "America/Toronto",
      isClosed: true,
      closedReason: "Holiday",
      hours: [{ open: "10:00", close: "22:00" }],
      slots: [],
    });
    expect(closed.closedReason).toBe("Holiday");
    expect(closed.hours[0].open).toBe("10:00");

    expect(
      createBookingResultSchema.parse({
        ok: false,
        error: "slotUnavailable",
      }),
    ).toEqual({ ok: false, error: "slotUnavailable" });

    expect(() =>
      createBookingResultSchema.parse({ ok: false, error: "unknown" }),
    ).toThrow();
  });
});

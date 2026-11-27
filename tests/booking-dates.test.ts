import { describe, expect, it } from "vitest";
import {
  BOOKING_DAY_COUNT,
  addDaysToDateString,
  formatBookingDayParts,
  formatBookingTime,
  getBookingDayDates,
  todayInTimeZone,
} from "@/lib/bookings/dates";

describe("guest booking dates", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDaysToDateString("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDaysToDateString("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToDateString("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("builds the booking window from the restaurant's calendar date", () => {
    const dates = getBookingDayDates("2026-11-28");
    expect(dates).toHaveLength(BOOKING_DAY_COUNT);
    expect(dates[0]).toBe("2026-11-28");
    expect(dates.at(-1)).toBe("2026-12-11");
  });

  it("uses the restaurant timezone rather than the browser timezone", () => {
    expect(
      todayInTimeZone(
        "America/Toronto",
        new Date("2026-11-28T02:30:00.000Z"),
      ),
    ).toBe("2026-11-27");
    expect(
      todayInTimeZone(
        "America/Toronto",
        new Date("2026-11-28T05:00:00.000Z"),
      ),
    ).toBe("2026-11-28");
  });

  it("formats date and time chips for guests", () => {
    const parts = formatBookingDayParts("2026-11-28", "en-US");
    expect(parts.weekday).toBe("Sat");
    expect(parts.full).toContain("November");
    expect(formatBookingTime("18:30", "en-US")).toBe("6:30 PM");
    expect(formatBookingTime("18:30", "fr-FR")).toBe("18:30");
  });
});

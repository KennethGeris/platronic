import { describe, expect, it } from "vitest";
import {
  closureFormValues,
  closureInputSchema,
  parseWeeklyHoursForm,
  weeklyHoursFormValues,
  weeklyHoursSchema,
} from "@/lib/hours/schemas";
import {
  defaultWeeklyHours,
  formatHourRange,
  getDaySchedule,
  googleMapsHref,
  isDateClosed,
  isBookableSlot,
  normalizeTime,
  normalizeWeeklyHours,
  weekdayFromDateString,
  type WeeklyHourInput,
} from "@/lib/hours/schedule";

const hours: WeeklyHourInput[] = defaultWeeklyHours().map((hour) =>
  hour.weekday === 1
    ? { ...hour, openTime: "11:00", closeTime: "21:00" }
    : hour.weekday === 0
      ? { ...hour, isClosed: true }
      : hour,
);

describe("opening hours schedule", () => {
  it("maps date strings to PostgreSQL weekday numbers", () => {
    expect(weekdayFromDateString("2026-11-29")).toBe(0);
    expect(weekdayFromDateString("2026-11-30")).toBe(1);
    expect(weekdayFromDateString("2026-12-05")).toBe(6);
  });

  it("returns only the requested day's windows", () => {
    expect(getDaySchedule(hours, [], "2026-11-30")).toEqual({
      windows: [{ open: "11:00", close: "21:00" }],
      closed: false,
      reason: null,
    });
    expect(getDaySchedule(hours, [], "2026-11-29").closed).toBe(true);
  });

  it("lets an inclusive closure range override weekly hours", () => {
    const closure = {
      startsOn: "2026-11-28",
      endsOn: "2026-11-30",
      reason: "Holiday",
    };

    for (const date of ["2026-11-28", "2026-11-29", "2026-11-30"]) {
      expect(getDaySchedule(hours, [closure], date)).toEqual({
        windows: [],
        closed: true,
        reason: "Holiday",
      });
      expect(isDateClosed(hours, [closure], date)).toBe(true);
    }
    expect(isDateClosed(hours, [closure], "2026-12-01")).toBe(false);
    expect(isDateClosed(hours, [], "2026-11-28")).toBe(false);

    // An optional reason is only display copy; the whole range still closes.
    expect(
      getDaySchedule(hours, [{ ...closure, reason: null }], "2026-11-29"),
    ).toEqual({ windows: [], closed: true, reason: null });
    expect(
      isDateClosed(hours, [{ ...closure, reason: "" }], "2026-11-30"),
    ).toBe(true);
  });

  it("requires a reservation to finish before closing", () => {
    const windows = [{ open: "11:00", close: "21:00" }];

    expect(isBookableSlot(windows, "10:30")).toBe(false);
    expect(isBookableSlot(windows, "11:00")).toBe(true);
    expect(isBookableSlot(windows, "19:30")).toBe(true);
    expect(isBookableSlot(windows, "20:00")).toBe(false);
  });

  it("normalizes database times and fills missing weekdays", () => {
    expect(normalizeTime("11:00:00")).toBe("11:00");
    const normalized = normalizeWeeklyHours([
      { weekday: 2, open_time: "12:00:00", close_time: "20:00:00", is_closed: false },
    ]);

    expect(normalized).toHaveLength(7);
    expect(normalized[2]).toMatchObject({ openTime: "12:00", closeTime: "20:00" });
    expect(normalized[3]).toMatchObject({ openTime: "10:00", closeTime: "22:00" });
  });

  it("builds a Google Maps search link only for real addresses", () => {
    expect(googleMapsHref("  123 Rue Saint-Denis, Montréal  ")).toBe(
      "https://www.google.com/maps/search/?api=1&query=123%20Rue%20Saint-Denis%2C%20Montr%C3%A9al",
    );
    expect(googleMapsHref("  ")).toBeNull();
    expect(googleMapsHref(null)).toBeNull();
  });

  it("formats ranges for guests", () => {
    expect(formatHourRange({ open: "11:00", close: "21:00" }, "en-CA")).toBe(
      "11:00 a.m.–9:00 p.m.",
    );
  });
});

describe("opening hours form schemas", () => {
  it("accepts the seven weekdays from FormData", () => {
    const formData = new FormData();
    for (let weekday = 0; weekday < 7; weekday += 1) {
      formData.set(`openTime-${weekday}`, "10:00");
      formData.set(`closeTime-${weekday}`, "22:00");
    }
    formData.set("closed-0", "on");

    const parsed = parseWeeklyHoursForm(formData);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data[0]).toEqual({
      weekday: 0,
      openTime: "10:00",
      closeTime: "22:00",
      isClosed: true,
    });
  });

  it("rejects duplicate weekdays and inverted times", () => {
    const valid = defaultWeeklyHours();
    expect(
      weeklyHoursSchema.safeParse([...valid, valid[0]]).success,
    ).toBe(false);
    expect(
      weeklyHoursSchema.safeParse(
        valid.map((hour, index) =>
          index === 0 ? { ...hour, openTime: "22:00", closeTime: "10:00" } : hour,
        ),
      ).success,
    ).toBe(false);
  });

  it("accepts a valid closure range", () => {
    const parsed = closureInputSchema.safeParse({
      startsOn: "2026-12-01",
      endsOn: "2026-12-03",
      reason: "Holiday",
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual({
      startsOn: "2026-12-01",
      endsOn: "2026-12-03",
      reason: "Holiday",
    });
  });

  it("rejects an inverted closure range", () => {
    expect(
      closureInputSchema.safeParse({
        startsOn: "2026-12-03",
        endsOn: "2026-12-01",
        reason: "",
      }).success,
    ).toBe(false);
  });

  it("rejects a closure range longer than 30 days", () => {
    expect(
      closureInputSchema.safeParse({
        startsOn: "2026-01-01",
        endsOn: "2026-01-31",
        reason: "",
      }).success,
    ).toBe(false);
  });

  it("keeps raw weekly fields so a failed save does not erase edits", () => {
    const formData = new FormData();
    formData.set("openTime-0", "25:99");
    formData.set("closeTime-0", "09:00");
    formData.set("closed-1", "on");
    formData.set("openTime-2", "11:30");

    const values = weeklyHoursFormValues(formData);

    expect(values).toHaveLength(7);
    expect(values[0]).toEqual({
      weekday: 0,
      openTime: "25:99",
      closeTime: "09:00",
      isClosed: false,
    });
    expect(values[1]).toEqual({
      weekday: 1,
      openTime: "",
      closeTime: "",
      isClosed: true,
    });
    expect(values[2]).toMatchObject({ openTime: "11:30", closeTime: "" });
  });

  it("keeps raw closure fields so a duplicate does not erase the draft", () => {
    const formData = new FormData();
    formData.set("startsOn", "2026-12-03");
    formData.set("endsOn", "2026-12-01");
    formData.set("reason", "  Holiday  ");

    expect(closureFormValues(formData)).toEqual({
      startsOn: "2026-12-03",
      endsOn: "2026-12-01",
      reason: "  Holiday  ",
    });
    expect(closureFormValues(new FormData())).toEqual({
      startsOn: "",
      endsOn: "",
      reason: "",
    });
  });
});

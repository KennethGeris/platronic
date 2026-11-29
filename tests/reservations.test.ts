import { describe, expect, it } from "vitest";
import {
  RESERVATION_STATUSES,
  canDeleteReservation,
  dateTimeLocalToIso,
  hasReservationConflict,
  isActiveReservationStatus,
  isArchivedReservationStatus,
  isPastReservation,
  reservationFormValues,
  reservationSchema,
  tableHasEnoughSeats,
  toDateTimeLocal,
} from "@/lib/reservations/schemas";

const reservationInput = {
  customerName: "  Ada Lovelace  ",
  customerPhone: " ",
  partySize: "4",
  reservedAt: "2026-11-27T19:30",
  durationMinutes: "90",
  tableId: "",
  status: "pending",
  notes: "  Window seat  ",
};

describe("reservationFormValues", () => {
  it("keeps raw invalid input so a failed save does not erase the draft", () => {
    const data = new FormData();
    data.set("customerName", "  Ada Lovelace  ");
    data.set("customerPhone", "555-0100");
    data.set("partySize", "0");
    data.set("reservedAt", "2026-02-30T19:30");
    data.set("durationMinutes", "10");
    data.set("tableId", "not-a-uuid");
    data.set("status", "seated");
    data.set("notes", "  Window seat  ");

    expect(reservationFormValues(data)).toEqual({
      customerName: "  Ada Lovelace  ",
      customerPhone: "555-0100",
      partySize: "0",
      reservedAt: "2026-02-30T19:30",
      durationMinutes: "10",
      tableId: "not-a-uuid",
      status: "seated",
      notes: "  Window seat  ",
    });
  });

  it("uses form defaults for missing fields", () => {
    expect(reservationFormValues(new FormData())).toEqual({
      customerName: "",
      customerPhone: "",
      partySize: "2",
      reservedAt: "",
      durationMinutes: "90",
      tableId: "",
      status: "pending",
      notes: "",
    });
  });
});

describe("reservationSchema", () => {
  it("trims values, coerces numbers, and maps empty fields to null", () => {
    const parsed = reservationSchema.safeParse(reservationInput);

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual({
      customerName: "Ada Lovelace",
      customerPhone: null,
      partySize: 4,
      reservedAt: "2026-11-27T19:30",
      durationMinutes: 90,
      tableId: null,
      status: "pending",
      notes: "Window seat",
    });
  });

  it("defaults duration and status", () => {
    const parsed = reservationSchema.parse({
      ...reservationInput,
      durationMinutes: undefined,
      status: undefined,
    });

    expect(parsed.durationMinutes).toBe(90);
    expect(parsed.status).toBe("pending");
  });

  it("rejects invalid dates, party sizes, and statuses", () => {
    expect(
      reservationSchema.safeParse({
        ...reservationInput,
        reservedAt: "2026-02-30T19:30",
      }).success,
    ).toBe(false);
    expect(
      reservationSchema.safeParse({ ...reservationInput, partySize: "0" })
        .success,
    ).toBe(false);
    expect(
      reservationSchema.safeParse({ ...reservationInput, status: "seated_now" })
        .success,
    ).toBe(false);
  });
});

describe("reservation statuses and timezone conversion", () => {
  it("exposes the five supported statuses", () => {
    expect(RESERVATION_STATUSES).toEqual([
      "pending",
      "confirmed",
      "seated",
      "cancelled",
      "no_show",
    ]);
  });

  it("separates active statuses from archived ones", () => {
    expect(
      (["pending", "confirmed", "seated"] as const).map(
        isActiveReservationStatus,
      ),
    ).toEqual([true, true, true]);
    expect(
      (["cancelled", "no_show"] as const).map(isActiveReservationStatus),
    ).toEqual([false, false]);
    expect(
      (["cancelled", "no_show"] as const).map(isArchivedReservationStatus),
    ).toEqual([true, true]);
  });

  it("converts restaurant-local times to UTC across daylight saving", () => {
    expect(
      dateTimeLocalToIso("2026-11-27T19:30", "America/Toronto"),
    ).toBe("2026-11-28T00:30:00.000Z");
    expect(
      dateTimeLocalToIso("2026-07-10T19:30", "America/Toronto"),
    ).toBe("2026-07-10T23:30:00.000Z");
  });

  it("round-trips formatted local times", () => {
    const iso = dateTimeLocalToIso("2026-11-27T19:30", "America/Toronto");
    expect(iso).not.toBeNull();
    if (!iso) return;
    expect(toDateTimeLocal(new Date(iso), "America/Toronto")).toBe(
      "2026-11-27T19:30",
    );
  });

  it("rejects nonexistent local times", () => {
    expect(
      dateTimeLocalToIso("2026-03-08T02:30", "America/Toronto"),
    ).toBeNull();
  });
});

describe("reservation lifecycle helpers", () => {
  const now = new Date("2026-11-27T18:00:00.000Z");
  const future = {
    reserved_at: "2026-11-27T20:00:00.000Z",
    duration_minutes: 90,
    status: "confirmed" as const,
  };
  const ended = {
    reserved_at: "2026-11-27T16:00:00.000Z",
    duration_minutes: 90,
    status: "seated" as const,
  };

  it("uses the full duration when deciding whether a reservation is past", () => {
    expect(isPastReservation(future, now)).toBe(false);
    expect(isPastReservation(ended, now)).toBe(true);
    expect(isPastReservation({ ...future, status: "cancelled" }, now)).toBe(true);
  });

  it("only allows completed, archived bookings to be deleted", () => {
    expect(canDeleteReservation(ended, now)).toBe(false);
    expect(canDeleteReservation({ ...future, status: "cancelled" }, now)).toBe(
      false,
    );
    expect(canDeleteReservation({ ...ended, status: "no_show" }, now)).toBe(true);
  });

  it("checks table capacity", () => {
    expect(tableHasEnoughSeats(4, 4)).toBe(true);
    expect(tableHasEnoughSeats(2, 4)).toBe(false);
  });
});

describe("reservation overlap checks", () => {
  const tableId = "table-1";
  const candidate = {
    tableId,
    reservedAt: "2026-11-27T20:00:00.000Z",
    durationMinutes: 90,
    status: "pending" as const,
  };
  const existing = {
    id: "reservation-1",
    table_id: tableId,
    reserved_at: "2026-11-27T21:00:00.000Z",
    duration_minutes: 60,
    status: "confirmed" as const,
  };

  it("detects overlapping bookings on the same table", () => {
    expect(hasReservationConflict(candidate, [existing])).toBe(true);
  });

  it("allows back-to-back bookings", () => {
    expect(
      hasReservationConflict(candidate, [
        { ...existing, reserved_at: "2026-11-27T21:30:00.000Z" },
      ]),
    ).toBe(false);
  });

  it("ignores other tables, archived bookings, and the edited row", () => {
    expect(
      hasReservationConflict(candidate, [
        { ...existing, table_id: "table-2" },
        { ...existing, status: "cancelled" },
        { ...existing, status: "no_show" },
      ]),
    ).toBe(false);
    expect(hasReservationConflict(candidate, [existing], existing.id)).toBe(
      false,
    );
  });

  it("detects a longer existing booking that starts before the candidate", () => {
    expect(
      hasReservationConflict(candidate, [
        {
          ...existing,
          reserved_at: "2026-11-27T19:00:00.000Z",
          duration_minutes: 180,
        },
      ]),
    ).toBe(true);
  });
});

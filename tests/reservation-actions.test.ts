import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  canAccessModule: vi.fn(),
  canManageReservations: vi.fn(),
  getReservableTable: vi.fn(),
  findOverlappingReservations: vi.fn(),
  insertReservation: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

vi.mock("@/lib/auth/dal", () => ({
  requireSession: mocks.requireSession,
}));

vi.mock("@/lib/modules/access", () => ({
  canAccessModule: mocks.canAccessModule,
}));

vi.mock("@/lib/auth/roles", () => ({
  canManageReservations: mocks.canManageReservations,
  canManageRestaurant: vi.fn(() => true),
}));

vi.mock("@/lib/reservations/repository", () => ({
  getReservableTable: mocks.getReservableTable,
  findOverlappingReservations: mocks.findOverlappingReservations,
  insertReservation: mocks.insertReservation,
  getReservation: vi.fn(),
  updateReservation: vi.fn(),
  setReservationStatus: vi.fn(),
  deleteReservation: vi.fn(),
  listReservableTables: vi.fn(),
}));

import { createReservationAction } from "@/lib/reservations/actions";

function reservationForm(): FormData {
  const formData = new FormData();
  formData.set("customerName", "Ada Lovelace");
  formData.set("customerPhone", "416-555-1234");
  formData.set("partySize", "4");
  formData.set("reservedAt", "2026-11-27T19:30");
  formData.set("durationMinutes", "90");
  formData.set("tableId", TABLE_ID);
  formData.set("status", "pending");
  formData.set("notes", "Window seat");
  return formData;
}

describe("createReservationAction error handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireSession.mockResolvedValue({
      role: "owner",
      user: { id: "owner-1" },
      restaurant: {
        id: TENANT_ID,
        timezone: "America/Toronto",
      },
    });
    mocks.canAccessModule.mockReturnValue(true);
    mocks.canManageReservations.mockReturnValue(true);
    mocks.findOverlappingReservations.mockResolvedValue([]);
    mocks.insertReservation.mockResolvedValue(undefined);
  });

  it("returns the generic form error when the table lookup fails", async () => {
    mocks.getReservableTable.mockRejectedValue(new Error("tables down"));

    await expect(
      createReservationAction({}, reservationForm()),
    ).resolves.toEqual({ error: "generic" });
    expect(mocks.insertReservation).not.toHaveBeenCalled();
  });

  it("still saves a healthy reservation", async () => {
    mocks.getReservableTable.mockResolvedValue({
      id: TABLE_ID,
      label: "t1",
      seats: 4,
    });

    await expect(
      createReservationAction({}, reservationForm()),
    ).resolves.toEqual({ success: true });
    expect(mocks.insertReservation).toHaveBeenCalledTimes(1);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/reservations");
  });
});

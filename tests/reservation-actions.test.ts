import { beforeEach, describe, expect, it, vi } from "vitest";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_TABLE_ID = "33333333-3333-4333-8333-333333333333";
const RESERVATION_ID = "44444444-4444-4444-8444-444444444444";

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  canAccessModule: vi.fn(),
  canManageReservations: vi.fn(),
  getReservableTable: vi.fn(),
  getExistingReservationTable: vi.fn(),
  findOverlappingReservations: vi.fn(),
  insertReservation: vi.fn(),
  getReservation: vi.fn(),
  updateReservation: vi.fn(),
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
  getExistingReservationTable: mocks.getExistingReservationTable,
  findOverlappingReservations: mocks.findOverlappingReservations,
  insertReservation: mocks.insertReservation,
  getReservation: mocks.getReservation,
  updateReservation: mocks.updateReservation,
  setReservationStatus: vi.fn(),
  deleteReservation: vi.fn(),
  listReservableTables: vi.fn(),
}));

import {
  createReservationAction,
  updateReservationAction,
} from "@/lib/reservations/actions";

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
    ).resolves.toMatchObject({ error: "generic" });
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

describe("updateReservationAction session integrity", () => {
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
    mocks.getReservation.mockResolvedValue({
      status: "seated",
      table_id: TABLE_ID,
      table_session_id: "session-1",
    });
  });

  function seatedForm(tableId: string): FormData {
    const formData = reservationForm();
    formData.set("id", RESERVATION_ID);
    formData.set("status", "seated");
    formData.set("tableId", tableId);
    return formData;
  }

  it("rejects moving a seated reservation off its live session", async () => {
    mocks.getReservableTable.mockResolvedValue({
      id: OTHER_TABLE_ID,
      label: "t2",
      seats: 4,
    });

    await expect(
      updateReservationAction({}, seatedForm(OTHER_TABLE_ID)),
    ).resolves.toMatchObject({ error: "invalidInput" });
    expect(mocks.updateReservation).not.toHaveBeenCalled();
  });

  it("still allows notes edits on a seated reservation", async () => {
    mocks.getExistingReservationTable.mockResolvedValue({
      id: TABLE_ID,
      label: "t1",
      seats: 4,
    });

    await expect(
      updateReservationAction({}, seatedForm(TABLE_ID)),
    ).resolves.toEqual({ success: true });
    expect(mocks.updateReservation).toHaveBeenCalledTimes(1);
  });
});

describe("updateReservationAction archived tables", () => {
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
  });

  function editForm(tableId: string): FormData {
    const formData = reservationForm();
    formData.set("id", RESERVATION_ID);
    formData.set("status", "confirmed");
    formData.set("tableId", tableId);
    return formData;
  }

  it("allows an unchanged table that was archived after booking", async () => {
    mocks.getReservation.mockResolvedValue({
      status: "confirmed",
      table_id: TABLE_ID,
      table_session_id: null,
    });
    mocks.getExistingReservationTable.mockResolvedValue({
      id: TABLE_ID,
      label: "t1",
      seats: 4,
    });

    await expect(
      updateReservationAction({}, editForm(TABLE_ID)),
    ).resolves.toEqual({ success: true });
    expect(mocks.getExistingReservationTable).toHaveBeenCalledWith(
      TENANT_ID,
      TABLE_ID,
    );
    expect(mocks.getReservableTable).not.toHaveBeenCalled();
    expect(mocks.updateReservation).toHaveBeenCalledTimes(1);
  });

  it("still rejects assigning a different inactive table", async () => {
    mocks.getReservation.mockResolvedValue({
      status: "confirmed",
      table_id: null,
      table_session_id: null,
    });
    mocks.getReservableTable.mockResolvedValue(null);

    await expect(
      updateReservationAction({}, editForm(OTHER_TABLE_ID)),
    ).resolves.toMatchObject({ error: "invalidTable" });
    expect(mocks.getExistingReservationTable).not.toHaveBeenCalled();
    expect(mocks.updateReservation).not.toHaveBeenCalled();
  });
});

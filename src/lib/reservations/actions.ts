"use server";

import { revalidatePath } from "next/cache";
import { requireSession, type ActiveSession } from "@/lib/auth/dal";
import {
  canManageRestaurant,
  canManageReservations,
} from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  canDeleteReservation,
  dateTimeLocalToIso,
  hasReservationConflict,
  isActiveReservationStatus,
  isArchivedReservationStatus,
  reservationDeleteInputSchema,
  reservationSchema,
  reservationStatusInputSchema,
  tableHasEnoughSeats,
  type ReservationInput,
} from "@/lib/reservations/schemas";
import {
  deleteReservation,
  findOverlappingReservations,
  getExistingReservationTable,
  getReservation,
  getReservableTable,
  insertReservation,
  setReservationStatus,
  updateReservation,
} from "@/lib/reservations/repository";
import type { ReservationFormState, ReservationWrite } from "@/lib/reservations/types";

async function requireReservationManager(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "reservations") ||
    !canManageReservations(session.role)
  ) {
    return null;
  }
  return session;
}

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function parseForm(formData: FormData) {
  return reservationSchema.safeParse({
    customerName: text(formData, "customerName"),
    customerPhone: text(formData, "customerPhone"),
    partySize: text(formData, "partySize"),
    reservedAt: text(formData, "reservedAt"),
    durationMinutes: text(formData, "durationMinutes"),
    tableId: text(formData, "tableId"),
    status: text(formData, "status"),
    notes: text(formData, "notes"),
  });
}

async function toWrite(
  session: ActiveSession,
  input: ReservationInput,
  currentTableId?: string | null,
): Promise<
  { ok: true; value: ReservationWrite } | { ok: false; error: ReservationFormState["error"] }
> {
  const reservedAt = dateTimeLocalToIso(
    input.reservedAt,
    session.restaurant.timezone,
  );
  if (!reservedAt) {
    return { ok: false, error: "invalidDate" };
  }

  let tableId = input.tableId;
  if (tableId) {
    // The edit form keeps an existing assignment even if that table was
    // archived later. Allow an unchanged table through a non-status-filtered
    // lookup, while still rejecting new assignments to inactive tables.
    const table =
      currentTableId && tableId === currentTableId
        ? await getExistingReservationTable(session.restaurant.id, tableId)
        : await getReservableTable(session.restaurant.id, tableId);
    if (!table) {
      return { ok: false, error: "invalidTable" };
    }
    if (!tableHasEnoughSeats(table.seats, input.partySize)) {
      return { ok: false, error: "tableTooSmall" };
    }
  } else {
    tableId = null;
  }

  return {
    ok: true,
    value: {
      tableId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      partySize: input.partySize,
      reservedAt,
      durationMinutes: input.durationMinutes,
      status: input.status,
      notes: input.notes,
    },
  };
}

async function tableIsAvailable(
  session: ActiveSession,
  write: ReservationWrite,
  excludeId?: string,
): Promise<boolean> {
  if (!write.tableId) {
    return true;
  }
  const existing = await findOverlappingReservations(
    session.restaurant.id,
    write,
    excludeId,
  );
  return !hasReservationConflict(write, existing, excludeId);
}

export async function createReservationAction(
  _previous: ReservationFormState,
  formData: FormData,
): Promise<ReservationFormState> {
  const session = await requireReservationManager();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = parseForm(formData);
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    const write = await toWrite(session, parsed.data);
    if (!write.ok) {
      return { error: write.error };
    }
    if (!(await tableIsAvailable(session, write.value))) {
      return { error: "tableUnavailable" };
    }
    await insertReservation(
      session.restaurant.id,
      write.value,
      session.user.id,
    );
    revalidatePath("/reservations");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function updateReservationAction(
  _previous: ReservationFormState,
  formData: FormData,
): Promise<ReservationFormState> {
  const session = await requireReservationManager();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = reservationDeleteInputSchema.safeParse({
    id: text(formData, "id"),
  });
  const parsed = parseForm(formData);
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    const current = await getReservation(session.restaurant.id, idResult.data.id);
    if (!current) {
      return { error: "invalidReservation" };
    }

    const write = await toWrite(session, parsed.data, current.table_id);
    if (!write.ok) {
      return { error: write.error };
    }
    // A seated booking owns an open table session with its orders and payments.
    // Moving it here would leave that session behind on the old table; staff
    // must use the table-transfer flow instead.
    if (
      (current.status === "seated" || current.table_session_id) &&
      (write.value.tableId !== current.table_id ||
        write.value.status !== "seated")
    ) {
      return { error: "invalidInput" };
    }
    if (!(await tableIsAvailable(session, write.value, idResult.data.id))) {
      return { error: "tableUnavailable" };
    }

    await updateReservation(
      session.restaurant.id,
      idResult.data.id,
      write.value,
    );
    revalidatePath("/reservations");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function setReservationStatusAction(
  formData: FormData,
): Promise<void> {
  const session = await requireReservationManager();
  if (!session) {
    return;
  }

  const parsed = reservationStatusInputSchema.safeParse({
    id: text(formData, "id"),
    status: text(formData, "status"),
  });
  if (!parsed.success) {
    return;
  }

  try {
    const current = await getReservation(session.restaurant.id, parsed.data.id);
    if (!current) {
      return;
    }
    // Cancelled and no-show bookings no longer hold their table. Reactivating
    // one here would skip the seat and overlap checks used for new bookings.
    if (
      isArchivedReservationStatus(current.status) &&
      isActiveReservationStatus(parsed.data.status)
    ) {
      return;
    }
    await setReservationStatus(
      session.restaurant.id,
      parsed.data.id,
      parsed.data.status,
    );
    revalidatePath("/reservations");
  } catch {
    // The unchanged row is shown on reload; RLS also blocks the write.
  }
}

/**
 * Deletes are intentionally narrow. Resolved, completed bookings can be
 * removed by owners/managers; active bookings must be cancelled or marked as
 * no-show instead.
 */
export async function deleteReservationAction(
  formData: FormData,
): Promise<void> {
  const session = await requireReservationManager();
  if (!session || !canManageRestaurant(session.role)) {
    return;
  }

  const parsed = reservationDeleteInputSchema.safeParse({
    id: text(formData, "id"),
  });
  if (!parsed.success) {
    return;
  }

  try {
    const current = await getReservation(session.restaurant.id, parsed.data.id);
    if (!current || !canDeleteReservation(current, new Date())) {
      return;
    }
    await deleteReservation(session.restaurant.id, parsed.data.id);
    revalidatePath("/reservations");
  } catch {
    // See setReservationStatusAction.
  }
}

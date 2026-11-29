"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth/dal";
import { redactSessionDetailAmounts } from "@/lib/auth/redact-money";
import {
  canManageTableSession,
  canViewBillTotals,
} from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { getFloorSnapshot } from "@/lib/floor-plans/repository";
import { tableBelongsToTenant } from "@/lib/tables/repository";
import { getReservation } from "@/lib/reservations/repository";
import {
  closeSessionSchema,
  mergeSessionSchema,
  openSessionSchema,
  transferSessionSchema,
} from "./schemas";
import {
  closeTableSession,
  getSessionDetail,
  linkOrdersToSession,
  linkOrderToSession,
  mergeTableSession,
  openTableSession,
  transferTableSession,
} from "./repository";
import type { SessionFormState, SessionRpcResult } from "./types";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function optionalText(formData: FormData, key: string): string | null {
  const value = text(formData, key);
  return value === "" ? null : value;
}

function numberOrNull(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapError(result: SessionRpcResult): SessionFormState {
  if (result.ok) {
    return { success: true };
  }
  const raw = (result.error ?? "").toLowerCase();
  if (raw.includes("forbidden")) {
    return { error: "forbidden" };
  }
  if (raw.includes("unpaid") || raw.includes("balance")) {
    return { error: "unpaidBalance" };
  }
  if (raw.includes("closed")) {
    return { error: "alreadyClosed" };
  }
  if (raw.includes("invalidtable") || raw.includes("inactive")) {
    return { error: "invalidTable" };
  }
  if (raw.includes("conflict") || raw.includes("occupied") || raw.includes("double")) {
    return { error: "conflict" };
  }
  if (raw.includes("invalid") || raw.includes("slot")) {
    return { error: "invalidInput" };
  }
  return { error: "generic" };
}

function revalidateFloorPaths(): void {
  revalidatePath("/floor");
  revalidatePath("/floor-plan");
  revalidatePath("/tables");
  revalidatePath("/orders");
}

/**
 * Seating succeeds even if the adoption write fails; log it loudly rather than
 * rolling back a valid session. The repository re-checks tenant and session.
 */
async function adoptTableOrders(
  tenantId: string,
  tableId: string,
  sessionId: string,
): Promise<void> {
  try {
    await linkOrdersToSession(tenantId, tableId, sessionId);
  } catch (error) {
    console.error("[table session] failed to adopt existing table orders", {
      tenantId,
      tableId,
      sessionId,
      error,
    });
  }
}

/**
 * Online forms omit this field; queued replays carry the tenant they were
 * created for. A mismatch must fail before touching a session in the newly
 * active restaurant.
 */
function rejectForeignTenant(
  formData: FormData,
  tenantId: string,
): SessionFormState | null {
  const scope = optionalText(formData, "restaurantId");
  if (!scope) {
    return null;
  }
  const parsed = z.string().uuid().safeParse(scope);
  if (!parsed.success) {
    return { error: "invalidInput" };
  }
  return parsed.data === tenantId ? null : { error: "forbidden" };
}

async function requireSessionActor() {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "floor") ||
    !canManageTableSession(session.role)
  ) {
    return null;
  }
  return session;
}

export async function openTableSessionAction(
  _previous: SessionFormState,
  formData: FormData,
): Promise<SessionFormState> {
  const session = await requireSessionActor();
  if (!session) {
    return { error: "forbidden" };
  }
  const scopeError = rejectForeignTenant(formData, session.restaurant.id);
  if (scopeError) {
    return scopeError;
  }

  const sessionId = text(formData, "sessionId") || randomUUID();
  const parsed = openSessionSchema.safeParse({
    sessionId,
    tableId: text(formData, "tableId"),
    partySize: numberOrNull(text(formData, "partySize")),
    clientCreatedAt: text(formData, "clientCreatedAt") || new Date().toISOString(),
    customerId: optionalText(formData, "customerId"),
    reservationId: optionalText(formData, "reservationId"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }
  if (!(await tableBelongsToTenant(session.restaurant.id, parsed.data.tableId))) {
    return { error: "invalidTable" };
  }
  if (
    parsed.data.reservationId &&
    !(await getReservation(session.restaurant.id, parsed.data.reservationId))
  ) {
    return { error: "invalidInput" };
  }

  const result = await openTableSession(parsed.data);
  const state = mapError(result);
  if (state.success) {
    await adoptTableOrders(
      session.restaurant.id,
      parsed.data.tableId,
      parsed.data.sessionId,
    );
    revalidateFloorPaths();
  }
  return state;
}

export async function closeTableSessionAction(
  _previous: SessionFormState,
  formData: FormData,
): Promise<SessionFormState> {
  const session = await requireSessionActor();
  if (!session) {
    return { error: "forbidden" };
  }
  const scopeError = rejectForeignTenant(formData, session.restaurant.id);
  if (scopeError) {
    return scopeError;
  }

  const parsed = closeSessionSchema.safeParse({
    sessionId: text(formData, "sessionId"),
    clientCreatedAt: text(formData, "clientCreatedAt") || new Date().toISOString(),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  const result = await closeTableSession(parsed.data);
  const state = mapError(result);
  if (state.success) {
    revalidateFloorPaths();
  }
  return state;
}

export async function transferTableSessionAction(
  _previous: SessionFormState,
  formData: FormData,
): Promise<SessionFormState> {
  const session = await requireSessionActor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = transferSessionSchema.safeParse({
    sessionId: text(formData, "sessionId"),
    toTableId: text(formData, "toTableId"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }
  if (!(await tableBelongsToTenant(session.restaurant.id, parsed.data.toTableId))) {
    return { error: "invalidTable" };
  }

  const result = await transferTableSession(parsed.data);
  const state = mapError(result);
  if (state.success) {
    revalidateFloorPaths();
  }
  return state;
}

export async function mergeTableSessionAction(
  _previous: SessionFormState,
  formData: FormData,
): Promise<SessionFormState> {
  const session = await requireSessionActor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = mergeSessionSchema.safeParse({
    sessionId: text(formData, "sessionId"),
    targetSessionId: text(formData, "targetSessionId"),
  });
  if (!parsed.success || parsed.data.sessionId === parsed.data.targetSessionId) {
    return { error: "invalidInput" };
  }

  const result = await mergeTableSession(parsed.data);
  const state = mapError(result);
  if (state.success) {
    revalidateFloorPaths();
  }
  return state;
}

export async function seatReservationAction(formData: FormData): Promise<void> {
  const session = await requireSessionActor();
  if (!session) {
    return;
  }

  const reservationId = text(formData, "reservationId");
  const parsed = z.string().uuid().safeParse(reservationId);
  if (!parsed.success) {
    return;
  }
  const reservation = await getReservation(session.restaurant.id, parsed.data);
  if (!reservation || !reservation.table_id) {
    return;
  }

  const sessionId = text(formData, "sessionId") || randomUUID();
  const result = await openTableSession({
    sessionId,
    tableId: reservation.table_id,
    partySize: reservation.party_size,
    clientCreatedAt: new Date().toISOString(),
    customerId: reservation.customer_id,
    reservationId: reservation.id,
  });
  if (result.ok) {
    await adoptTableOrders(session.restaurant.id, reservation.table_id, sessionId);
    revalidateFloorPaths();
  }
}

export async function linkOrderToSessionAction(formData: FormData): Promise<void> {
  const session = await requireSessionActor();
  if (!session) {
    return;
  }
  const orderId = z.string().uuid().safeParse(text(formData, "orderId"));
  const sessionId = z.string().uuid().safeParse(text(formData, "sessionId"));
  if (!orderId.success || !sessionId.success) {
    return;
  }
  if (await linkOrderToSession(session.restaurant.id, orderId.data, sessionId.data)) {
    revalidateFloorPaths();
  }
}

/**
 * Recovery pass for visits opened before the automatic adoption code shipped,
 * or for a seating where the adoption write was retried and failed. The client
 * calls this once when the live floor mounts; it is still a server action with
 * the same role and tenant checks as every other session mutation.
 */
export async function reconcileOpenSessionOrdersAction(): Promise<void> {
  const session = await requireSessionActor();
  if (!session) {
    return;
  }

  const snapshot = await getFloorSnapshot(session.restaurant.id);
  const openSessions = snapshot.sessions.filter(
    (candidate) => candidate.status === "open",
  );
  let linked = 0;
  for (const candidate of openSessions) {
    linked += await linkOrdersToSession(
      session.restaurant.id,
      candidate.table_id,
      candidate.id,
    );
  }
  if (linked > 0) {
    revalidateFloorPaths();
  }
}

export async function fetchSessionDetailAction(sessionId: string) {
  const session = await requireSession();
  if (!canAccessModule(session.role, "floor")) {
    throw new Error("forbidden");
  }
  const parsed = z.string().uuid().safeParse(sessionId);
  if (!parsed.success) {
    throw new Error("invalidInput");
  }
  const canViewTotals = canViewBillTotals(session.role);
  const detail = await getSessionDetail(session.restaurant.id, parsed.data);
  return {
    detail: canViewTotals ? detail : redactSessionDetailAmounts(detail),
    canViewTotals,
  };
}

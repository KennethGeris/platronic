/** Shared, serializable types for the reservations admin surface. */

import type { DiningTableRow, ReservationRow } from "@/types/database";

export type ReservationFormState = {
  error?:
    | "invalidInput"
    | "invalidDate"
    | "forbidden"
    | "invalidTable"
    | "tableTooSmall"
    | "invalidReservation"
    | "invalidStatus"
    | "unsafeDelete"
    | "generic";
  success?: boolean;
};

export type ReservationTable = Pick<DiningTableRow, "id" | "label" | "seats">;

/** A reservation joined with its table details from the same tenant. */
export type ReservationWithTable = ReservationRow & {
  table: ReservationTable | null;
};

/** Server-side write shape; tenant identity never comes from the client. */
export type ReservationWrite = {
  tableId: string | null;
  customerName: string;
  customerPhone: string | null;
  partySize: number;
  reservedAt: string;
  durationMinutes: number;
  status: ReservationRow["status"];
  notes: string | null;
};

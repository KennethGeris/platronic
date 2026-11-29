/** Shared, serializable types for the tables admin surface. */

import type { TableFormValues } from "@/lib/tables/schemas";

export type TableFormState = {
  error?: "invalidInput" | "forbidden" | "invalidTable" | "generic";
  success?: boolean;
  values?: TableFormValues;
};

/** One card on the printable QR sheet. */
export type PrintableTable = {
  id: string;
  label: string;
  seats: number;
  qrToken: string;
  qrUrl: string;
  qrDataUrl: string;
};

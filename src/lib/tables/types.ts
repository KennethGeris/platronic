/** Shared, serializable types for the tables admin surface. */

export type TableFormState = {
  error?: "invalidInput" | "forbidden" | "invalidTable" | "generic";
  success?: boolean;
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

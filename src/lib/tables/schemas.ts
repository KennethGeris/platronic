import { z } from "zod";
import type { TableStatus } from "@/types/database";

export const TABLE_STATUSES = [
  "available",
  "occupied",
  "reserved",
  "inactive",
] as const;

export const tableLabelSchema = z
  .string()
  .trim()
  .min(1, "Label is required")
  .max(80);

export const tableSeatsSchema = z.coerce
  .number()
  .int("Seats must be a whole number")
  .min(1, "Seats must be greater than zero")
  .max(200);

export const tableStatusSchema = z.enum(TABLE_STATUSES);
export const tableIdSchema = z.string().uuid();

/**
 * Matches tokens minted by this app. Existing seed data uses shorter tokens,
 * so this is applied when generating/validating new tokens, not when reading.
 */
export const qrTokenSchema = z
  .string()
  .trim()
  .min(1, "QR token is required")
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, "QR token contains invalid characters");

export const tableSchema = z.object({
  label: tableLabelSchema,
  seats: tableSeatsSchema,
  status: tableStatusSchema.default("available"),
});

export const tableStatusInputSchema = z.object({
  id: tableIdSchema,
  status: tableStatusSchema,
});

export type TableInput = z.infer<typeof tableSchema>;
export type TableStatusInput = z.infer<typeof tableStatusSchema>;

/** Raw submitted strings so validation errors can repopulate the form. */
export type TableFormValues = {
  label: string;
  seats: string;
  status: string;
};

export function tableFormValues(formData: FormData): TableFormValues {
  const text = (key: string, fallback: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : fallback;
  };

  return {
    label: text("label", ""),
    seats: text("seats", "2"),
    status: text("status", "available"),
  };
}

/**
 * `is_active` and `status` can drift: archiving from the tables page writes
 * only `status`. Treat either signal as inactive so a floor-plan save cannot
 * silently re-activate a table that staff intentionally archived.
 */
export function isTableActive(
  table: { is_active: boolean; status: TableStatus },
): boolean {
  return table.is_active && table.status !== "inactive";
}

/** Absolute URL encoded in a table's QR code. */
export function buildTableQrUrl(
  appUrl: string,
  slug: string,
  qrToken: string,
): string {
  const base = appUrl.trim().replace(/\/+$/, "");
  return `${base}/r/${encodeURIComponent(slug)}/${encodeURIComponent(qrToken)}`;
}

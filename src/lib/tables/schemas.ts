import { z } from "zod";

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

/** Absolute URL encoded in a table's QR code. */
export function buildTableQrUrl(
  appUrl: string,
  slug: string,
  qrToken: string,
): string {
  const base = appUrl.trim().replace(/\/+$/, "");
  return `${base}/r/${encodeURIComponent(slug)}/${encodeURIComponent(qrToken)}`;
}

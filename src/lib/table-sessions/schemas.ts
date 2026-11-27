import { z } from "zod";

export const TABLE_SESSION_STATUSES = ["open", "closed", "merged"] as const;
export type TableSessionStatus = (typeof TABLE_SESSION_STATUSES)[number];

export const sessionIdSchema = z.string().uuid();
export const tableSessionStatusSchema = z.enum(TABLE_SESSION_STATUSES);

const tableIdSchema = z.string().uuid();
const clientCreatedAtSchema = z.string().datetime();

export const openSessionSchema = z.object({
  sessionId: sessionIdSchema,
  tableId: tableIdSchema,
  partySize: z.number().int().min(1).max(200),
  clientCreatedAt: clientCreatedAtSchema,
  customerId: z.string().uuid().nullable().optional(),
  reservationId: z.string().uuid().nullable().optional(),
});

export const closeSessionSchema = z.object({
  sessionId: sessionIdSchema,
  clientCreatedAt: clientCreatedAtSchema,
});

export const transferSessionSchema = z.object({
  sessionId: sessionIdSchema,
  toTableId: tableIdSchema,
});

export const mergeSessionSchema = z.object({
  sessionId: sessionIdSchema,
  targetSessionId: sessionIdSchema,
});

export const SESSION_ERROR_CODES = [
  "forbidden",
  "invalidInput",
  "invalidTable",
  "alreadyClosed",
  "unpaidBalance",
  "conflict",
  "generic",
] as const;
export type SessionErrorCode = (typeof SESSION_ERROR_CODES)[number];

export type OpenSessionInput = z.infer<typeof openSessionSchema>;
export type CloseSessionInput = z.infer<typeof closeSessionSchema>;
export type TransferSessionInput = z.infer<typeof transferSessionSchema>;
export type MergeSessionInput = z.infer<typeof mergeSessionSchema>;

/**
 * Pure outbox rules. No Dexie, React, or browser globals live here so the
 * queue behaviour can be tested directly with plain objects.
 */

export type OutboxOperation =
  | "createOrder"
  | "openTableSession"
  | "closeTableSession";

export type OutboxItemInput = {
  id: string;
  quantity: number;
};

export type CreateOrderPayload = {
  orderId: string;
  clientCreatedAt: string;
  orderType: "dine_in" | "takeout";
  tableId: string | null;
  notes: string;
  items: OutboxItemInput[];
};

export type OpenTableSessionPayload = {
  sessionId: string;
  tableId: string;
  partySize: number;
  clientCreatedAt: string;
  customerId?: string | null;
  reservationId?: string | null;
};

export type CloseTableSessionPayload = {
  sessionId: string;
  clientCreatedAt: string;
};

type OutboxEntryCommon = {
  /** Row id. For createOrder this is the client order id; session writes use
   * an operation-prefixed row id so open and close can coexist in the queue. */
  id: string;
  restaurantId: string;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  /** Set after a failed attempt; the entry is not retried before this time. */
  nextAttemptAt: string | null;
};

/** Discriminated by `operation` so each payload is checked at the call site. */
export type OutboxEntry =
  | (OutboxEntryCommon & {
      operation: "createOrder";
      payload: CreateOrderPayload;
    })
  | (OutboxEntryCommon & {
      operation: "openTableSession";
      payload: OpenTableSessionPayload;
    })
  | (OutboxEntryCommon & {
      operation: "closeTableSession";
      payload: CloseTableSessionPayload;
    });

/** Distributes `Pick` over the union so operation and payload stay correlated. */
type OutboxEntryIdentity = OutboxEntry extends infer T
  ? T extends OutboxEntry
    ? Pick<T, "id" | "operation" | "payload">
    : never
  : never;

export const BASE_RETRY_MS = 1_000;
export const MAX_RETRY_MS = 60_000;
export const MAX_ATTEMPTS = 5;

/** Oldest first, with the client id as a stable tie-breaker. */
export function sortOutboxEntries(
  entries: readonly OutboxEntry[],
): OutboxEntry[] {
  return [...entries].sort((a, b) => {
    const byTime = Date.parse(a.createdAt) - Date.parse(b.createdAt);
    if (byTime !== 0) {
      return byTime;
    }
    return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
  });
}

/** A queued write is identified by its operation and client write UUID. */
export function outboxDedupeKey(entry: OutboxEntryIdentity): string {
  switch (entry.operation) {
    case "createOrder":
      return `${entry.operation}:${entry.payload.orderId || entry.id}`;
    case "openTableSession":
    case "closeTableSession":
      return `${entry.operation}:${entry.payload.sessionId || entry.id}`;
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

export function dedupeOutboxEntries(
  entries: readonly OutboxEntry[],
): OutboxEntry[] {
  const seen = new Set<string>();
  return sortOutboxEntries(entries).filter((entry) => {
    const key = outboxDedupeKey(entry);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

/** Exponential backoff: 1s, 2s, 4s, 8s, ... capped at 60s. */
export function retryDelayMs(
  attempts: number,
  baseMs = BASE_RETRY_MS,
  maxMs = MAX_RETRY_MS,
): number {
  const exponent = Math.min(30, Math.max(0, Math.floor(attempts)));
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

export function normalizeError(error: unknown): string {
  if (error instanceof Error) {
    return (error.message || error.name).slice(0, 300);
  }
  if (typeof error === "string") {
    return error.slice(0, 300);
  }
  return "unknown error";
}

export function withFailedAttempt(
  entry: OutboxEntry,
  error: unknown,
  now = Date.now(),
): OutboxEntry {
  const attempts = entry.attempts + 1;
  return {
    ...entry,
    attempts,
    lastError: normalizeError(error),
    nextAttemptAt: new Date(now + retryDelayMs(attempts - 1)).toISOString(),
  };
}

export function isEntryDue(entry: OutboxEntry, now = Date.now()): boolean {
  if (!entry.nextAttemptAt) {
    return true;
  }
  const scheduled = Date.parse(entry.nextAttemptAt);
  return Number.isNaN(scheduled) || scheduled <= now;
}

export function shouldRetry(entry: OutboxEntry): boolean {
  return entry.attempts < MAX_ATTEMPTS;
}

/** Manual retry makes a failed entry due now without hiding its failure. */
export function markRetryNow(entry: OutboxEntry): OutboxEntry {
  return { ...entry, nextAttemptAt: null };
}

export function getQueueCounts(entries: readonly OutboxEntry[]): {
  pending: number;
  failed: number;
  exhausted: number;
} {
  let pending = 0;
  let failed = 0;
  let exhausted = 0;
  for (const entry of entries) {
    if (entry.lastError) {
      failed += 1;
      if (!shouldRetry(entry)) {
        exhausted += 1;
      }
    } else {
      pending += 1;
    }
  }
  return { pending, failed, exhausted };
}

/** Earliest scheduled retry that is still in the future. */
export function nextScheduledAttemptAt(
  entries: readonly OutboxEntry[],
  now = Date.now(),
): string | null {
  let earliest: number | null = null;
  for (const entry of entries) {
    if (!entry.lastError || !shouldRetry(entry) || !entry.nextAttemptAt) {
      continue;
    }
    const scheduled = Date.parse(entry.nextAttemptAt);
    if (Number.isNaN(scheduled) || scheduled <= now) {
      continue;
    }
    if (earliest === null || scheduled < earliest) {
      earliest = scheduled;
    }
  }
  return earliest === null ? null : new Date(earliest).toISOString();
}

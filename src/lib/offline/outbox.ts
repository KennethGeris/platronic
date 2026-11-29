import { getOfflineDb } from "./db";
import { publishQueueEntries } from "./queue-events";
import {
  dedupeOutboxEntries,
  shouldRetry,
  withFailedAttempt,
  type CloseTableSessionPayload,
  type CreateOrderPayload,
  type OpenTableSessionPayload,
  type OutboxEntry,
} from "./queue-logic";

/**
 * Dexie-backed outbox. The queue is intentionally small: one row per
 * client-generated order id, oldest first, replayed sequentially by sync.ts.
 */
export async function listOutboxEntries(): Promise<OutboxEntry[]> {
  const all = await getOfflineDb().outbox.toArray();
  const entries = dedupeOutboxEntries(all);

  if (entries.length !== all.length) {
    const keep = new Set(entries.map((entry) => entry.id));
    const duplicates = all.filter((entry) => !keep.has(entry.id)).map((entry) => entry.id);
    if (duplicates.length > 0) {
      await getOfflineDb().outbox.bulkDelete(duplicates);
    }
  }

  publishQueueEntries(entries);
  return entries;
}

export async function enqueueCreateOrder(
  payload: CreateOrderPayload,
  restaurantId: string,
): Promise<OutboxEntry> {
  const entry: OutboxEntry = {
    id: payload.orderId,
    operation: "createOrder",
    payload,
    restaurantId,
    createdAt: payload.clientCreatedAt,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
  };

  await getOfflineDb().outbox.put(entry);
  await listOutboxEntries();
  return entry;
}

/**
 * Open and close of the same visit must both stay queued, so the Dexie row id
 * is operation-prefixed while dedupe still keys off the client session UUID.
 */
function sessionRowId(
  operation: "openTableSession" | "closeTableSession",
  sessionId: string,
): string {
  return `${operation}:${sessionId}`;
}

export async function enqueueOpenTableSession(
  payload: OpenTableSessionPayload,
  restaurantId: string,
): Promise<OutboxEntry> {
  const entry: OutboxEntry = {
    id: sessionRowId("openTableSession", payload.sessionId),
    operation: "openTableSession",
    payload,
    restaurantId,
    createdAt: payload.clientCreatedAt,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
  };

  await getOfflineDb().outbox.put(entry);
  await listOutboxEntries();
  return entry;
}

export async function enqueueCloseTableSession(
  payload: CloseTableSessionPayload,
  restaurantId: string,
): Promise<OutboxEntry> {
  const entry: OutboxEntry = {
    id: sessionRowId("closeTableSession", payload.sessionId),
    operation: "closeTableSession",
    payload,
    restaurantId,
    createdAt: payload.clientCreatedAt,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
  };

  await getOfflineDb().outbox.put(entry);
  await listOutboxEntries();
  return entry;
}

export async function removeOutboxEntry(id: string): Promise<void> {
  await getOfflineDb().outbox.delete(id);
  await listOutboxEntries();
}

/**
 * Entries that exhausted their retries cannot be saved by tapping Retry again.
 * Give staff a deliberate way to drop them so the queue (and sign-out) is not
 * permanently blocked by a write the server has already rejected.
 */
export async function discardExhaustedOutboxEntries(): Promise<number> {
  const db = getOfflineDb();
  const entries = await db.outbox.toArray();
  const exhausted = entries.filter(
    (entry) => Boolean(entry.lastError) && !shouldRetry(entry),
  );
  if (exhausted.length === 0) {
    return 0;
  }

  await db.outbox.bulkDelete(exhausted.map((entry) => entry.id));
  await listOutboxEntries();
  return exhausted.length;
}

export async function markOutboxEntryFailed(
  id: string,
  error: unknown,
  now = Date.now(),
): Promise<OutboxEntry | null> {
  const db = getOfflineDb();
  const entry = await db.outbox.get(id);
  if (!entry) {
    return null;
  }

  const updated = withFailedAttempt(entry, error, now);
  await db.outbox.put(updated);
  await listOutboxEntries();
  return updated;
}

/** Manual retry clears the failure state and backoff for retryable writes. */
export async function resetFailedOutboxEntries(): Promise<void> {
  const db = getOfflineDb();
  // Exhausted entries are deliberately excluded: their discard flow is the
  // only way to restore full retry budget for a write the server rejected.
  const failed = (await db.outbox.toArray()).filter(
    (entry) => Boolean(entry.lastError) && shouldRetry(entry),
  );
  if (failed.length === 0) {
    return;
  }

  await db.outbox.bulkPut(
    failed.map((entry) => ({
      ...entry,
      attempts: 0,
      lastError: null,
      nextAttemptAt: null,
    })),
  );
  await listOutboxEntries();
}

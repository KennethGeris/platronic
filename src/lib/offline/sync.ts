import { createOrderAction } from "@/lib/orders/actions";
import {
  listOutboxEntries,
  markOutboxEntryFailed,
  removeOutboxEntry,
  resetFailedOutboxEntries,
} from "./outbox";
import { publishQueueEntries, setQueueState } from "./queue-events";
import {
  isEntryDue,
  normalizeError,
  shouldRetry,
  sortOutboxEntries,
  type OutboxEntry,
} from "./queue-logic";

const POLL_MS = 5_000;

let started = false;
let draining = false;
let retryRequested = false;
let pollTimer: number | undefined;

function isOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

/** Rebuild the exact staff form payload so server-side pricing stays authoritative. */
function toFormData(entry: OutboxEntry): FormData {
  const formData = new FormData();
  formData.set("id", entry.payload.orderId);
  formData.set("orderId", entry.payload.orderId);
  formData.set("restaurantId", entry.restaurantId);
  formData.set("clientCreatedAt", entry.payload.clientCreatedAt);
  formData.set("orderType", entry.payload.orderType);
  formData.set("tableId", entry.payload.tableId ?? "");
  formData.set("notes", entry.payload.notes);
  for (const item of entry.payload.items) {
    formData.set(`item-${item.id}`, String(item.quantity));
  }
  return formData;
}

async function replayEntry(entry: OutboxEntry): Promise<void> {
  const state = await createOrderAction({}, toFormData(entry));
  if (state.success) {
    return;
  }

  // Replays of the same client order id are treated as success by the action,
  // so any remaining error is a real failure worth surfacing.
  throw new Error(state.error ?? "generic");
}

export async function drainOutbox(): Promise<void> {
  if (draining) {
    retryRequested = true;
    return;
  }

  if (!isOnline()) {
    const entries = await listOutboxEntries();
    publishQueueEntries(entries);
    setQueueState({ online: false, syncing: false });
    return;
  }

  draining = true;
  setQueueState({ online: true, syncing: true });

  try {
    const entries = await listOutboxEntries();
    const now = Date.now();
    const due = sortOutboxEntries(entries).filter(
      (entry) => isEntryDue(entry, now) && shouldRetry(entry),
    );

    for (const entry of due) {
      try {
        await replayEntry(entry);
        await removeOutboxEntry(entry.id);
      } catch (error) {
        await markOutboxEntryFailed(entry.id, error);
      }
    }

    const remaining = await listOutboxEntries();
    publishQueueEntries(remaining);
    setQueueState({
      online: true,
      syncing: false,
      lastError: remaining.find((entry) => entry.lastError)?.lastError ?? null,
    });
  } catch (error) {
    setQueueState({
      syncing: false,
      online: isOnline(),
      lastError: normalizeError(error),
    });
  } finally {
    draining = false;
    setQueueState({ syncing: false });
    if (retryRequested) {
      retryRequested = false;
      void drainOutbox();
    }
  }
}

export async function retryFailedOutboxEntries(): Promise<void> {
  await resetFailedOutboxEntries();
  if (draining) {
    retryRequested = true;
    return;
  }
  await drainOutbox();
}

function handleConnectivityChange(): void {
  setQueueState({ online: isOnline() });
  if (isOnline()) {
    void drainOutbox();
  }
}

/** Idempotent startup; safe to call from a React effect under Strict Mode. */
export function startOutboxSync(): void {
  if (started || typeof window === "undefined") {
    return;
  }
  started = true;

  window.addEventListener("online", handleConnectivityChange);
  window.addEventListener("offline", handleConnectivityChange);
  pollTimer = window.setInterval(() => {
    void drainOutbox();
  }, POLL_MS);

  handleConnectivityChange();
  void drainOutbox();
}

export function stopOutboxSync(): void {
  if (!started || typeof window === "undefined") {
    return;
  }
  started = false;
  window.removeEventListener("online", handleConnectivityChange);
  window.removeEventListener("offline", handleConnectivityChange);
  if (pollTimer !== undefined) {
    window.clearInterval(pollTimer);
    pollTimer = undefined;
  }
  setQueueState({ syncing: false, online: isOnline() });
}

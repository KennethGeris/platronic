import { createOrderAction } from "@/lib/orders/actions";
import {
  closeTableSessionAction,
  openTableSessionAction,
} from "@/lib/table-sessions/actions";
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

type ReplayState = { success?: boolean; error?: string };

/** `success` settles the entry; every error is left in the queue for retry. */
function settleReplay(state: ReplayState): void {
  if (state.success) {
    return;
  }
  throw new Error(state.error ?? "generic");
}

/** Rebuild the exact staff form payload so server-side pricing stays authoritative. */
function toFormData(entry: OutboxEntry): FormData {
  const formData = new FormData();
  switch (entry.operation) {
    case "createOrder": {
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
      break;
    }
    case "openTableSession": {
      formData.set("restaurantId", entry.restaurantId);
      formData.set("sessionId", entry.payload.sessionId);
      formData.set("tableId", entry.payload.tableId);
      formData.set("partySize", String(entry.payload.partySize));
      formData.set("clientCreatedAt", entry.payload.clientCreatedAt);
      formData.set("customerId", entry.payload.customerId ?? "");
      formData.set("reservationId", entry.payload.reservationId ?? "");
      break;
    }
    case "closeTableSession": {
      formData.set("restaurantId", entry.restaurantId);
      formData.set("sessionId", entry.payload.sessionId);
      formData.set("clientCreatedAt", entry.payload.clientCreatedAt);
      break;
    }
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
  return formData;
}

async function replayEntry(entry: OutboxEntry): Promise<void> {
  switch (entry.operation) {
    case "createOrder": {
      const state = await createOrderAction({}, toFormData(entry));
      // Replays of the same client order id are treated as success by the
      // action, so any remaining error is a real failure worth surfacing.
      settleReplay(state);
      return;
    }
    case "openTableSession": {
      settleReplay(await openTableSessionAction({}, toFormData(entry)));
      return;
    }
    case "closeTableSession": {
      settleReplay(await closeTableSessionAction({}, toFormData(entry)));
      return;
    }
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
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
      // The connection can drop after the initial check. Leaving untouched
      // entries queued lets the online event retry them without spending a
      // retry attempt on a connectivity failure.
      if (!isOnline()) {
        break;
      }
      try {
        await replayEntry(entry);
        await removeOutboxEntry(entry.id);
      } catch (error) {
        if (!isOnline()) {
          break;
        }
        await markOutboxEntryFailed(entry.id, error);
      }
    }

    const remaining = await listOutboxEntries();
    publishQueueEntries(remaining);
    setQueueState({
      online: isOnline(),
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

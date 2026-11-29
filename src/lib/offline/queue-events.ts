import { getQueueCounts, type OutboxEntry } from "./queue-logic";

export type QueueSnapshot = {
  pending: number;
  failed: number;
  /** Failed entries that will never be retried and need a deliberate discard. */
  exhausted: number;
  syncing: boolean;
  online: boolean;
  lastError: string | null;
  updatedAt: number;
};

let snapshot: QueueSnapshot = {
  pending: 0,
  failed: 0,
  exhausted: 0,
  syncing: false,
  online: true,
  lastError: null,
  updatedAt: 0,
};

const listeners = new Set<() => void>();

export function subscribeQueue(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stable object identity between updates, as required by useSyncExternalStore. */
export function getQueueSnapshot(): QueueSnapshot {
  return snapshot;
}

export function getServerQueueSnapshot(): QueueSnapshot {
  return snapshot;
}

export function setQueueState(patch: Partial<QueueSnapshot>): void {
  snapshot = { ...snapshot, ...patch, updatedAt: Date.now() };
  for (const listener of listeners) {
    listener();
  }
}

export function publishQueueEntries(entries: readonly OutboxEntry[]): void {
  setQueueState(getQueueCounts(entries));
}

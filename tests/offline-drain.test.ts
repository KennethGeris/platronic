import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxEntry } from "@/lib/offline/queue-logic";

vi.mock("@/lib/orders/actions", () => ({ createOrderAction: vi.fn() }));
vi.mock("@/lib/table-sessions/actions", () => ({
  openTableSessionAction: vi.fn(),
  closeTableSessionAction: vi.fn(),
}));
vi.mock("@/lib/offline/outbox", () => ({
  listOutboxEntries: vi.fn(),
  markOutboxEntryFailed: vi.fn(),
  removeOutboxEntry: vi.fn(),
  resetFailedOutboxEntries: vi.fn(),
}));
vi.mock("@/lib/offline/queue-events", () => ({
  publishQueueEntries: vi.fn(),
  setQueueState: vi.fn(),
}));

import { closeTableSessionAction } from "@/lib/table-sessions/actions";
import {
  listOutboxEntries,
  markOutboxEntryFailed,
  removeOutboxEntry,
} from "@/lib/offline/outbox";
import { setQueueState } from "@/lib/offline/queue-events";
import { drainOutbox } from "@/lib/offline/sync";

function entry(id: string): OutboxEntry {
  const createdAt = new Date("2026-11-29T12:00:00.000Z").toISOString();
  return {
    id,
    operation: "closeTableSession",
    payload: { sessionId: id, clientCreatedAt: createdAt },
    restaurantId: "restaurant-1",
    createdAt,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
  };
}

describe("drainOutbox", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stops replaying when the device goes offline mid-drain", async () => {
    const first = entry("a");
    const second = entry("b");
    vi.mocked(listOutboxEntries)
      .mockResolvedValueOnce([first, second])
      .mockResolvedValueOnce([second]);
    vi.mocked(removeOutboxEntry).mockResolvedValue();
    vi.mocked(markOutboxEntryFailed).mockResolvedValue(null);
    vi.mocked(closeTableSessionAction).mockImplementationOnce(async () => {
      vi.stubGlobal("navigator", { onLine: false });
      return { success: true };
    });

    await drainOutbox();

    expect(closeTableSessionAction).toHaveBeenCalledTimes(1);
    expect(removeOutboxEntry).toHaveBeenCalledTimes(1);
    expect(markOutboxEntryFailed).not.toHaveBeenCalled();

    const calls = vi.mocked(setQueueState).mock.calls;
    expect(calls.some(([patch]) => patch.online === false)).toBe(true);
    expect(calls[calls.length - 1][0]).toMatchObject({ syncing: false });
  });

  it("still records a retryable failure while online", async () => {
    const first = entry("a");
    vi.mocked(listOutboxEntries)
      .mockResolvedValueOnce([first])
      .mockResolvedValueOnce([first]);
    vi.mocked(markOutboxEntryFailed).mockResolvedValue(null);
    vi.mocked(closeTableSessionAction).mockResolvedValueOnce({
      error: "invalidInput",
    });

    await drainOutbox();

    expect(markOutboxEntryFailed).toHaveBeenCalledTimes(1);
    expect(removeOutboxEntry).not.toHaveBeenCalled();
  });
});

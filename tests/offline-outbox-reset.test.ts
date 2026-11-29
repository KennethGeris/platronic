import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OutboxEntry } from "@/lib/offline/queue-logic";

const mocks = vi.hoisted(() => ({
  toArray: vi.fn(),
  bulkPut: vi.fn(),
  bulkDelete: vi.fn(),
  put: vi.fn(),
  publishQueueEntries: vi.fn(),
}));

vi.mock("@/lib/offline/db", () => ({
  getOfflineDb: () => ({ outbox: mocks }),
}));
vi.mock("@/lib/offline/queue-events", () => ({
  publishQueueEntries: mocks.publishQueueEntries,
}));

import { resetFailedOutboxEntries } from "@/lib/offline/outbox";

function entry(id: string, attempts: number, lastError: string | null): OutboxEntry {
  const createdAt = new Date("2026-11-29T12:00:00.000Z").toISOString();
  return {
    id,
    operation: "closeTableSession",
    payload: { sessionId: id, clientCreatedAt: createdAt },
    restaurantId: "restaurant-1",
    createdAt,
    attempts,
    lastError,
    nextAttemptAt: null,
  };
}

describe("resetFailedOutboxEntries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.bulkPut.mockResolvedValue(undefined);
  });

  it("does not give exhausted entries a fresh retry budget", async () => {
    const retryable = entry("retryable", 1, "server error");
    const exhausted = entry("exhausted", 5, "permanent rejection");
    const clean = entry("clean", 0, null);
    mocks.toArray.mockResolvedValue([retryable, exhausted, clean]);

    await resetFailedOutboxEntries();

    expect(mocks.bulkPut).toHaveBeenCalledTimes(1);
    expect(mocks.bulkPut.mock.calls[0][0]).toEqual([
      { ...retryable, attempts: 0, lastError: null, nextAttemptAt: null },
    ]);
  });

  it("does nothing when all failures are exhausted", async () => {
    mocks.toArray.mockResolvedValue([entry("exhausted", 5, "rejected")]);

    await resetFailedOutboxEntries();

    expect(mocks.bulkPut).not.toHaveBeenCalled();
  });
});

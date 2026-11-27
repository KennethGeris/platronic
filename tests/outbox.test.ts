import { describe, expect, it } from "vitest";
import {
  BASE_RETRY_MS,
  MAX_ATTEMPTS,
  dedupeOutboxEntries,
  getQueueCounts,
  isEntryDue,
  markRetryNow,
  nextScheduledAttemptAt,
  retryDelayMs,
  shouldRetry,
  sortOutboxEntries,
  withFailedAttempt,
  type CreateOrderPayload,
  type OutboxEntry,
} from "@/lib/offline/queue-logic";

function payload(orderId: string): CreateOrderPayload {
  return {
    orderId,
    clientCreatedAt: "2026-01-01T00:00:00.000Z",
    orderType: "dine_in",
    tableId: null,
    notes: "",
    items: [{ id: "11111111-1111-4111-8111-111111111111", quantity: 2 }],
  };
}

function entry(
  id: string,
  createdAt: string,
  overrides: Partial<OutboxEntry> = {},
): OutboxEntry {
  return {
    id,
    operation: "createOrder",
    payload: payload(id),
    restaurantId: "restaurant-1",
    createdAt,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
    ...overrides,
  };
}

describe("outbox queue ordering", () => {
  it("drains oldest entries first and breaks ties by id", () => {
    const entries = [
      entry("b", "2026-01-01T00:00:02.000Z"),
      entry("c", "2026-01-01T00:00:01.000Z"),
      entry("a", "2026-01-01T00:00:01.000Z"),
    ];

    expect(sortOutboxEntries(entries).map((item) => item.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  it("does not mutate the input array", () => {
    const entries = [
      entry("b", "2026-01-01T00:00:02.000Z"),
      entry("a", "2026-01-01T00:00:01.000Z"),
    ];
    sortOutboxEntries(entries);
    expect(entries.map((item) => item.id)).toEqual(["b", "a"]);
  });
});

describe("outbox dedupe", () => {
  it("keeps one entry per operation plus client order id", () => {
    const first = entry("aaa", "2026-01-01T00:00:01.000Z");
    const duplicate = entry("bbb", "2026-01-01T00:00:02.000Z", {
      payload: first.payload,
    });
    const other = entry("ccc", "2026-01-01T00:00:03.000Z");

    expect(
      dedupeOutboxEntries([duplicate, other, first]).map((item) => item.id),
    ).toEqual(["aaa", "ccc"]);
  });
});

describe("outbox retry backoff", () => {
  it("doubles the delay and caps it", () => {
    expect(retryDelayMs(0)).toBe(BASE_RETRY_MS);
    expect(retryDelayMs(1)).toBe(BASE_RETRY_MS * 2);
    expect(retryDelayMs(2)).toBe(BASE_RETRY_MS * 4);
    expect(retryDelayMs(30)).toBe(60_000);
  });

  it("stops automatic retries after the attempt limit", () => {
    const exhausted = entry("a", "2026-01-01T00:00:00.000Z", {
      attempts: MAX_ATTEMPTS,
    });
    expect(shouldRetry(exhausted)).toBe(false);
    expect(shouldRetry({ ...exhausted, attempts: MAX_ATTEMPTS - 1 })).toBe(true);
  });
});

describe("outbox failure state", () => {
  const now = Date.parse("2026-01-01T00:00:00.000Z");

  it("records an error and schedules the next attempt", () => {
    const failed = withFailedAttempt(
      entry("a", "2026-01-01T00:00:00.000Z"),
      new Error("network down"),
      now,
    );

    expect(failed.attempts).toBe(1);
    expect(failed.lastError).toBe("network down");
    expect(failed.nextAttemptAt).toBe("2026-01-01T00:00:01.000Z");
    expect(isEntryDue(failed, now)).toBe(false);
    expect(isEntryDue(failed, now + BASE_RETRY_MS)).toBe(true);
  });

  it("separates pending from failed counts", () => {
    const pending = entry("a", "2026-01-01T00:00:00.000Z");
    const failed = withFailedAttempt(
      entry("b", "2026-01-01T00:00:01.000Z"),
      "invalidItem",
      now,
    );

    expect(getQueueCounts([pending, failed])).toEqual({ pending: 1, failed: 1 });
    expect(nextScheduledAttemptAt([pending, failed], now)).toBe(
      "2026-01-01T00:00:01.000Z",
    );
  });

  it("manual retry clears the failure timer without hiding the error", () => {
    const failed = withFailedAttempt(
      entry("a", "2026-01-01T00:00:00.000Z"),
      "generic",
      now,
    );
    const retried = markRetryNow(failed);

    expect(isEntryDue(retried, now)).toBe(true);
    expect(retried.lastError).toBe("generic");
    expect(retried.nextAttemptAt).toBeNull();
  });
});

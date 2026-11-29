import { describe, expect, it } from "vitest";
import {
  BASE_RETRY_MS,
  MAX_ATTEMPTS,
  dedupeOutboxEntries,
  getQueueCounts,
  isEntryDue,
  markRetryNow,
  nextScheduledAttemptAt,
  outboxDedupeKey,
  retryDelayMs,
  shouldRetry,
  sortOutboxEntries,
  withFailedAttempt,
  type CreateOrderPayload,
  type OpenTableSessionPayload,
  type OutboxEntry,
} from "@/lib/offline/queue-logic";

type OrderEntry = Extract<OutboxEntry, { operation: "createOrder" }>;
type OpenSessionEntry = Extract<OutboxEntry, { operation: "openTableSession" }>;
type CloseSessionEntry = Extract<OutboxEntry, { operation: "closeTableSession" }>;

const SESSION_ID = "33333333-3333-4333-8333-333333333333";

function base(id: string, createdAt: string) {
  return {
    id,
    restaurantId: "restaurant-1",
    createdAt,
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
  };
}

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

function orderEntry(
  id: string,
  createdAt: string,
  overrides: Partial<Omit<OrderEntry, "operation">> = {},
): OrderEntry {
  return {
    ...base(id, createdAt),
    operation: "createOrder",
    payload: payload(id),
    ...overrides,
  };
}

function openSessionPayload(
  sessionId: string,
  clientCreatedAt: string,
): OpenTableSessionPayload {
  return {
    sessionId,
    tableId: "22222222-2222-4222-8222-222222222222",
    partySize: 2,
    clientCreatedAt,
    customerId: null,
    reservationId: null,
  };
}

function openSessionEntry(
  id: string,
  sessionId: string,
  createdAt: string,
  overrides: Partial<OpenTableSessionPayload> = {},
): OpenSessionEntry {
  return {
    ...base(id, createdAt),
    operation: "openTableSession",
    payload: { ...openSessionPayload(sessionId, createdAt), ...overrides },
  };
}

function closeSessionEntry(
  id: string,
  sessionId: string,
  createdAt: string,
): CloseSessionEntry {
  return {
    ...base(id, createdAt),
    operation: "closeTableSession",
    payload: { sessionId, clientCreatedAt: createdAt },
  };
}

describe("outbox queue ordering", () => {
  it("drains oldest entries first and breaks ties by id", () => {
    const entries = [
      orderEntry("b", "2026-01-01T00:00:02.000Z"),
      orderEntry("c", "2026-01-01T00:00:01.000Z"),
      orderEntry("a", "2026-01-01T00:00:01.000Z"),
    ];

    expect(sortOutboxEntries(entries).map((item) => item.id)).toEqual([
      "a",
      "c",
      "b",
    ]);
  });

  it("does not mutate the input array", () => {
    const entries = [
      orderEntry("b", "2026-01-01T00:00:02.000Z"),
      orderEntry("a", "2026-01-01T00:00:01.000Z"),
    ];
    sortOutboxEntries(entries);
    expect(entries.map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("sorts all three operations together by createdAt then id", () => {
    const entries = [
      closeSessionEntry("close:z", SESSION_ID, "2026-01-01T00:00:02.000Z"),
      orderEntry("b-order", "2026-01-01T00:00:01.000Z"),
      openSessionEntry("open:a", SESSION_ID, "2026-01-01T00:00:01.000Z"),
    ];

    expect(sortOutboxEntries(entries).map((item) => item.id)).toEqual([
      "b-order",
      "open:a",
      "close:z",
    ]);
  });
});

describe("outbox dedupe", () => {
  it("keeps one entry per operation plus client order id", () => {
    const first = orderEntry("aaa", "2026-01-01T00:00:01.000Z");
    const duplicate = orderEntry("bbb", "2026-01-01T00:00:02.000Z", {
      payload: first.payload,
    });
    const other = orderEntry("ccc", "2026-01-01T00:00:03.000Z");

    expect(
      dedupeOutboxEntries([duplicate, other, first]).map((item) => item.id),
    ).toEqual(["aaa", "ccc"]);
  });

  it("keeps one entry per operation plus client session id", () => {
    const open = openSessionEntry(
      "open:row-1",
      SESSION_ID,
      "2026-01-01T00:00:01.000Z",
    );
    const openDuplicate = openSessionEntry(
      "open:row-2",
      SESSION_ID,
      "2026-01-01T00:00:02.000Z",
    );
    const close = closeSessionEntry(
      "close:row-1",
      SESSION_ID,
      "2026-01-01T00:00:03.000Z",
    );
    const order = orderEntry("order-1", "2026-01-01T00:00:04.000Z");

    expect(
      dedupeOutboxEntries([openDuplicate, close, order, open]).map(
        (item) => item.id,
      ),
    ).toEqual(["open:row-1", "close:row-1", "order-1"]);
  });
});

describe("outbox dedupe keys", () => {
  it("uses the client order id for createOrder", () => {
    expect(
      outboxDedupeKey(orderEntry("row-1", "2026-01-01T00:00:00.000Z")),
    ).toBe("createOrder:row-1");
  });

  it("uses the client session id for both table session operations", () => {
    expect(
      outboxDedupeKey(
        openSessionEntry("open:row-1", SESSION_ID, "2026-01-01T00:00:01.000Z"),
      ),
    ).toBe(`openTableSession:${SESSION_ID}`);
    expect(
      outboxDedupeKey(
        closeSessionEntry("close:row-1", SESSION_ID, "2026-01-01T00:00:02.000Z"),
      ),
    ).toBe(`closeTableSession:${SESSION_ID}`);
  });

  it("falls back to the row id when a client id is missing", () => {
    expect(
      outboxDedupeKey(
        openSessionEntry("open:row-1", "", "2026-01-01T00:00:01.000Z"),
      ),
    ).toBe("openTableSession:open:row-1");
    expect(
      outboxDedupeKey(
        closeSessionEntry("close:row-1", "", "2026-01-01T00:00:02.000Z"),
      ),
    ).toBe("closeTableSession:close:row-1");
    expect(
      outboxDedupeKey(
        orderEntry("row-1", "2026-01-01T00:00:00.000Z", {
          payload: { ...payload(""), orderId: "" },
        }),
      ),
    ).toBe("createOrder:row-1");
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
    const exhausted = orderEntry("a", "2026-01-01T00:00:00.000Z", {
      attempts: MAX_ATTEMPTS,
    });
    expect(shouldRetry(exhausted)).toBe(false);
    expect(shouldRetry({ ...exhausted, attempts: MAX_ATTEMPTS - 1 })).toBe(true);
  });

  it("counts only failed entries that can no longer be retried as exhausted", () => {
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    const failed = withFailedAttempt(
      orderEntry("a", "2026-01-01T00:00:00.000Z"),
      "invalidItem",
      now,
    );
    const exhausted = withFailedAttempt(
      orderEntry("b", "2026-01-01T00:00:00.000Z", {
        attempts: MAX_ATTEMPTS - 1,
      }),
      "forbidden",
      now,
    );

    expect(getQueueCounts([failed, exhausted])).toEqual({
      pending: 0,
      failed: 2,
      exhausted: 1,
    });
  });
});

describe("outbox failure state", () => {
  const now = Date.parse("2026-01-01T00:00:00.000Z");

  it("records an error and schedules the next attempt", () => {
    const failed = withFailedAttempt(
      orderEntry("a", "2026-01-01T00:00:00.000Z"),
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
    const pending = orderEntry("a", "2026-01-01T00:00:00.000Z");
    const failed = withFailedAttempt(
      orderEntry("b", "2026-01-01T00:00:01.000Z"),
      "invalidItem",
      now,
    );

    expect(getQueueCounts([pending, failed])).toEqual({
      pending: 1,
      failed: 1,
      exhausted: 0,
    });
    expect(nextScheduledAttemptAt([pending, failed], now)).toBe(
      "2026-01-01T00:00:01.000Z",
    );
  });

  it("manual retry clears the failure timer without hiding the error", () => {
    const failed = withFailedAttempt(
      orderEntry("a", "2026-01-01T00:00:00.000Z"),
      "generic",
      now,
    );
    const retried = markRetryNow(failed);

    expect(isEntryDue(retried, now)).toBe(true);
    expect(retried.lastError).toBe("generic");
    expect(retried.nextAttemptAt).toBeNull();
  });
});

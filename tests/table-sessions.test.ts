import { describe, expect, it } from "vitest";
import {
  SESSION_ERROR_CODES,
  TABLE_SESSION_STATUSES,
  closeSessionSchema,
  mergeSessionSchema,
  openSessionSchema,
  sessionIdSchema,
  transferSessionSchema,
} from "@/lib/table-sessions/schemas";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_TABLE_ID = "33333333-3333-4333-8333-333333333333";
const CUSTOMER_ID = "44444444-4444-4444-8444-444444444444";
const RESERVATION_ID = "55555555-5555-4555-8555-555555555555";
const CREATED_AT = "2026-11-27T12:30:00.000Z";

const openInput = {
  sessionId: SESSION_ID,
  tableId: TABLE_ID,
  partySize: 4,
  clientCreatedAt: CREATED_AT,
};

describe("session constants", () => {
  it("exposes session statuses and error codes", () => {
    expect(TABLE_SESSION_STATUSES).toEqual(["open", "closed", "merged"]);
    expect(SESSION_ERROR_CODES).toEqual([
      "forbidden",
      "invalidInput",
      "invalidTable",
      "alreadyClosed",
      "unpaidBalance",
      "conflict",
      "generic",
    ]);
  });
});

describe("sessionIdSchema", () => {
  it("accepts UUIDs only", () => {
    expect(sessionIdSchema.safeParse(SESSION_ID).success).toBe(true);
    expect(sessionIdSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});

describe("openSessionSchema", () => {
  it("accepts a minimal open payload", () => {
    const parsed = openSessionSchema.safeParse(openInput);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toEqual(openInput);
  });

  it("accepts nullable customer and reservation ids", () => {
    const parsed = openSessionSchema.parse({
      ...openInput,
      customerId: CUSTOMER_ID,
      reservationId: RESERVATION_ID,
    });
    expect(parsed.customerId).toBe(CUSTOMER_ID);
    expect(parsed.reservationId).toBe(RESERVATION_ID);

    const withoutLinks = openSessionSchema.parse({
      ...openInput,
      customerId: null,
      reservationId: null,
    });
    expect(withoutLinks.customerId).toBeNull();
    expect(withoutLinks.reservationId).toBeNull();
  });

  it("rejects invalid ids, party sizes, and timestamps", () => {
    expect(
      openSessionSchema.safeParse({ ...openInput, sessionId: "bad" }).success,
    ).toBe(false);
    expect(
      openSessionSchema.safeParse({ ...openInput, tableId: "bad" }).success,
    ).toBe(false);
    for (const partySize of [0, -1, 201, 1.5]) {
      expect(
        openSessionSchema.safeParse({ ...openInput, partySize }).success,
      ).toBe(false);
    }
    expect(
      openSessionSchema.safeParse({ ...openInput, clientCreatedAt: "yesterday" })
        .success,
    ).toBe(false);
    expect(
      openSessionSchema.safeParse({ ...openInput, customerId: "bad" }).success,
    ).toBe(false);
    expect(
      openSessionSchema.safeParse({ ...openInput, reservationId: "bad" }).success,
    ).toBe(false);
  });
});

describe("closeSessionSchema", () => {
  it("accepts a session id with a client timestamp", () => {
    expect(
      closeSessionSchema.parse({ sessionId: SESSION_ID, clientCreatedAt: CREATED_AT }),
    ).toEqual({ sessionId: SESSION_ID, clientCreatedAt: CREATED_AT });
  });

  it("rejects missing or invalid fields", () => {
    expect(closeSessionSchema.safeParse({ sessionId: SESSION_ID }).success).toBe(false);
    expect(
      closeSessionSchema.safeParse({ sessionId: "bad", clientCreatedAt: CREATED_AT })
        .success,
    ).toBe(false);
    expect(
      closeSessionSchema.safeParse({ sessionId: SESSION_ID, clientCreatedAt: "bad" })
        .success,
    ).toBe(false);
  });
});

describe("transferSessionSchema", () => {
  it("accepts a target table UUID", () => {
    expect(
      transferSessionSchema.parse({ sessionId: SESSION_ID, toTableId: OTHER_TABLE_ID }),
    ).toEqual({ sessionId: SESSION_ID, toTableId: OTHER_TABLE_ID });
  });

  it("rejects invalid session or target table ids", () => {
    expect(
      transferSessionSchema.safeParse({ sessionId: "bad", toTableId: TABLE_ID }).success,
    ).toBe(false);
    expect(
      transferSessionSchema.safeParse({ sessionId: SESSION_ID, toTableId: "bad" }).success,
    ).toBe(false);
  });
});

describe("mergeSessionSchema", () => {
  it("accepts two session UUIDs", () => {
    const targetSessionId = "66666666-6666-4666-8666-666666666666";
    expect(
      mergeSessionSchema.parse({ sessionId: SESSION_ID, targetSessionId }),
    ).toEqual({ sessionId: SESSION_ID, targetSessionId });
  });

  it("rejects invalid session ids and a missing target", () => {
    expect(
      mergeSessionSchema.safeParse({ sessionId: SESSION_ID }).success,
    ).toBe(false);
    expect(
      mergeSessionSchema.safeParse({ sessionId: SESSION_ID, targetSessionId: "bad" })
        .success,
    ).toBe(false);
  });
});

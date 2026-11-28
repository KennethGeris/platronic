import { describe, expect, it } from "vitest";
import { paymentBelongsToSession } from "@/lib/table-sessions/repository";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_SESSION_ID = "22222222-2222-4222-8222-222222222222";
const ORDER_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_ORDER_ID = "44444444-4444-4444-8444-444444444444";

describe("paymentBelongsToSession", () => {
  it("counts a tender tagged directly to the session", () => {
    expect(
      paymentBelongsToSession(
        { order_id: OTHER_ORDER_ID, table_session_id: SESSION_ID },
        SESSION_ID,
        new Set([ORDER_ID]),
      ),
    ).toBe(true);
  });

  it("counts a legacy order-only tender from the counter RPC", () => {
    expect(
      paymentBelongsToSession(
        { order_id: ORDER_ID, table_session_id: null },
        SESSION_ID,
        new Set([ORDER_ID]),
      ),
    ).toBe(true);
  });

  it("excludes tenders from another order or session", () => {
    expect(
      paymentBelongsToSession(
        { order_id: OTHER_ORDER_ID, table_session_id: null },
        SESSION_ID,
        new Set([ORDER_ID]),
      ),
    ).toBe(false);
    expect(
      paymentBelongsToSession(
        { order_id: ORDER_ID, table_session_id: OTHER_SESSION_ID },
        SESSION_ID,
        new Set(),
      ),
    ).toBe(false);
  });
});

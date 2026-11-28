import { describe, expect, it } from "vitest";
import {
  redactFloorSnapshotAmounts,
  redactSessionDetailAmounts,
} from "@/lib/auth/redact-money";
import type { FloorSnapshot } from "@/lib/floor-plans/types";
import type { SessionDetail } from "@/lib/table-sessions/types";
import type {
  BillSplitItemRow,
  BillSplitRow,
  OrderItemRow,
  OrderRow,
  PaymentRow,
} from "@/types/database";

const order = {
  id: "22222222-2222-4222-8222-222222222222",
  order_number: 7,
  status: "served",
  subtotal_cents: 1000,
  tax_cents: 100,
  tip_cents: 200,
  total_cents: 1300,
} as OrderRow;

const payment = {
  id: "33333333-3333-4333-8333-333333333333",
  order_id: order.id,
  method: "cash",
  amount_cents: 1300,
  status: "completed",
} as PaymentRow;

const orderItem = {
  id: "44444444-4444-4444-8444-444444444444",
  order_id: order.id,
  name_en: "Burger",
  name_fr: "Burger",
  unit_price_cents: 1000,
  quantity: 1,
  line_total_cents: 1000,
} as OrderItemRow;

const split = {
  id: "55555555-5555-4555-8555-555555555555",
  label: "Split 1",
  amount_cents: 650,
  status: "open",
} as BillSplitRow;

const splitItem = {
  id: "66666666-6666-4666-8666-666666666666",
  bill_split_id: split.id,
  order_item_id: orderItem.id,
  quantity: 1,
  amount_cents: 500,
} as BillSplitItemRow;

describe("redactFloorSnapshotAmounts", () => {
  it("zeroes order and payment amounts while keeping operational fields", () => {
    const snapshot = {
      ready: true,
      plan: null,
      sections: [],
      tables: [],
      sessions: [],
      reservations: [],
      orders: [order],
      payments: [payment],
    } satisfies FloorSnapshot;

    const redacted = redactFloorSnapshotAmounts(snapshot);

    expect(redacted.orders[0]).toMatchObject({
      id: order.id,
      order_number: 7,
      status: "served",
      subtotal_cents: 0,
      tax_cents: 0,
      tip_cents: 0,
      total_cents: 0,
    });
    expect(redacted.payments[0]).toMatchObject({
      id: payment.id,
      method: "cash",
      amount_cents: 0,
    });
    expect(snapshot.orders[0].total_cents).toBe(1300);
    expect(snapshot.payments[0].amount_cents).toBe(1300);
  });
});

describe("redactSessionDetailAmounts", () => {
  it("zeroes bill, item, split, and payment amounts", () => {
    const detail = {
      session: {
        id: "11111111-1111-4111-8111-111111111111",
        table_id: "77777777-7777-4777-8777-777777777777",
        status: "open",
        party_size: 2,
      },
      orders: [{ ...order, items: [orderItem] }],
      payments: [payment],
      splits: [split],
      splitItems: [splitItem],
    } as SessionDetail;

    const redacted = redactSessionDetailAmounts(detail);

    expect(redacted?.session.id).toBe(detail.session.id);
    expect(redacted?.orders[0]).toMatchObject({
      total_cents: 0,
      subtotal_cents: 0,
      tax_cents: 0,
      tip_cents: 0,
    });
    expect(redacted?.orders[0].items[0]).toMatchObject({
      name_en: "Burger",
      quantity: 1,
      unit_price_cents: 0,
      line_total_cents: 0,
    });
    expect(redacted?.payments[0].amount_cents).toBe(0);
    expect(redacted?.splits[0].amount_cents).toBe(0);
    expect(redacted?.splitItems[0].amount_cents).toBe(0);
    expect(detail.orders[0].total_cents).toBe(1300);
    expect(detail.payments[0].amount_cents).toBe(1300);
  });

  it("keeps a missing detail missing", () => {
    expect(redactSessionDetailAmounts(null)).toBeNull();
  });
});

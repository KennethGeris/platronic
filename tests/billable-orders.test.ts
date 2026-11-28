import { describe, expect, it } from "vitest";
import {
  billableOrders,
  isBillableOrderStatus,
} from "@/lib/bills/eligibility";
import type { OrderRow } from "@/types/database";

function order(id: string, status: OrderRow["status"]): OrderRow {
  return { id, status, total_cents: 1000 } as OrderRow;
}

describe("billableOrders", () => {
  it("excludes cancelled tickets but keeps every active and paid status", () => {
    const orders = [
      order("draft", "draft"),
      order("placed", "placed"),
      order("preparing", "preparing"),
      order("ready", "ready"),
      order("served", "served"),
      order("paid", "paid"),
      order("cancelled", "cancelled"),
    ];

    expect(billableOrders(orders).map((item) => item.id)).toEqual([
      "draft",
      "placed",
      "preparing",
      "ready",
      "served",
      "paid",
    ]);
    expect(orders).toHaveLength(7);
  });

  it("classifies a cancelled order as non-billable", () => {
    expect(isBillableOrderStatus("cancelled")).toBe(false);
    expect(isBillableOrderStatus("served")).toBe(true);
  });
});

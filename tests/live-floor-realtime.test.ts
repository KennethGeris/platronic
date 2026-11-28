import { describe, expect, it } from "vitest";
import {
  invalidatesBillDetail,
  LIVE_FLOOR_REALTIME_TABLES,
} from "@/lib/floor-plans/realtime";

describe("LIVE_FLOOR_REALTIME_TABLES", () => {
  it("subscribes to published split changes", () => {
    expect(LIVE_FLOOR_REALTIME_TABLES).toContain("bill_splits");
  });

  it("keeps the original floor subscriptions", () => {
    expect(LIVE_FLOOR_REALTIME_TABLES).toEqual([
      "dining_tables",
      "table_sessions",
      "orders",
      "payments",
      "reservations",
      "bill_splits",
    ]);
  });
});

describe("invalidatesBillDetail", () => {
  it("refreshes the bill for order, payment, and split writes", () => {
    expect(invalidatesBillDetail("orders")).toBe(true);
    expect(invalidatesBillDetail("payments")).toBe(true);
    expect(invalidatesBillDetail("bill_splits")).toBe(true);
  });

  it("does not refetch the bill for unrelated floor events", () => {
    expect(invalidatesBillDetail("dining_tables")).toBe(false);
    expect(invalidatesBillDetail("table_sessions")).toBe(false);
    expect(invalidatesBillDetail("reservations")).toBe(false);
  });
});

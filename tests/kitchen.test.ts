import { describe, expect, it } from "vitest";
import {
  canKitchenTransition,
  filterActiveKitchenOrders,
  formatElapsedTime,
  kitchenTransitionSchema,
  nextKitchenStatuses,
} from "@/lib/kitchen/schemas";
import type { OrderStatus } from "@/types/database";

describe("kitchen transitions", () => {
  it("lets kitchen advance one station at a time", () => {
    expect(canKitchenTransition("kitchen", "placed", "preparing")).toBe(true);
    expect(canKitchenTransition("kitchen", "preparing", "ready")).toBe(true);
    expect(nextKitchenStatuses("kitchen", "placed")).toEqual(["preparing"]);
    expect(nextKitchenStatuses("kitchen", "ready")).toEqual([]);
  });

  it("lets managers and owners serve a ready ticket but not kitchen staff", () => {
    expect(canKitchenTransition("owner", "ready", "served")).toBe(true);
    expect(canKitchenTransition("manager", "ready", "served")).toBe(true);
    expect(canKitchenTransition("kitchen", "ready", "served")).toBe(false);
    expect(nextKitchenStatuses("manager", "ready")).toEqual(["served"]);
  });

  it("lets servers serve but not advance kitchen stations on this board", () => {
    expect(canKitchenTransition("server", "ready", "served")).toBe(true);
    expect(canKitchenTransition("server", "placed", "preparing")).toBe(false);
    expect(canKitchenTransition("cashier", "ready", "served")).toBe(false);
  });

  it("rejects jumps, cancellation, and terminal states", () => {
    expect(canKitchenTransition("kitchen", "placed", "ready")).toBe(false);
    expect(canKitchenTransition("kitchen", "preparing", "served")).toBe(false);
    expect(canKitchenTransition("owner", "placed", "cancelled")).toBe(false);
    expect(canKitchenTransition("owner", "paid", "served")).toBe(false);
    expect(nextKitchenStatuses("owner", "cancelled")).toEqual([]);
  });

  it("accepts only board targets from its input schema", () => {
    const orderId = "7b731ba7-a8f3-40f1-b3f8-6f4b2bfd7f62";
    expect(
      kitchenTransitionSchema.safeParse({ orderId, status: "ready" }).success,
    ).toBe(true);
    expect(
      kitchenTransitionSchema.safeParse({ orderId, status: "cancelled" })
        .success,
    ).toBe(false);
    expect(
      kitchenTransitionSchema.safeParse({ orderId: "not-a-uuid", status: "ready" })
        .success,
    ).toBe(false);
  });
});

describe("formatElapsedTime", () => {
  const now = Date.parse("2026-01-01T12:05:30.000Z");

  it("formats seconds, minutes, hours, and days", () => {
    expect(formatElapsedTime("2026-01-01T12:05:18.000Z", now)).toBe("12s");
    expect(formatElapsedTime("2026-01-01T11:53:30.000Z", now)).toBe("12m");
    expect(formatElapsedTime("2026-01-01T11:00:30.000Z", now)).toBe("1h 05m");
    expect(formatElapsedTime("2025-12-30T08:05:30.000Z", now)).toBe("2d 04h");
  });

  it("clamps future timestamps and handles invalid input", () => {
    expect(formatElapsedTime("2026-01-01T12:06:30.000Z", now)).toBe("0s");
    expect(formatElapsedTime("not-a-date", now)).toBe("—");
  });
});

describe("filterActiveKitchenOrders", () => {
  const rows: {
    id: string;
    status: OrderStatus;
    created_at: string;
  }[] = [
    { id: "a", status: "ready", created_at: "2026-01-01T10:00:00.000Z" },
    { id: "b", status: "placed", created_at: "2026-01-01T11:00:00.000Z" },
    { id: "c", status: "served", created_at: "2026-01-01T12:00:00.000Z" },
    { id: "d", status: "preparing", created_at: "2026-01-01T09:00:00.000Z" },
    { id: "e", status: "paid", created_at: "2026-01-01T08:00:00.000Z" },
    { id: "f", status: "draft", created_at: "2026-01-01T07:00:00.000Z" },
    { id: "g", status: "cancelled", created_at: "2026-01-01T06:00:00.000Z" },
  ];

  it("keeps only placed, preparing, and ready orders, newest first", () => {
    expect(filterActiveKitchenOrders(rows).map((row) => row.id)).toEqual([
      "b",
      "a",
      "d",
    ]);
  });

  it("does not mutate the input array", () => {
    filterActiveKitchenOrders(rows);
    expect(rows.map((row) => row.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
      "g",
    ]);
  });
});

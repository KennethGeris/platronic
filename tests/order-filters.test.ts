import { describe, expect, it } from "vitest";
import {
  ACTIVE_ORDER_STATUSES,
  ORDER_LIST_VIEWS,
  parseOrderListView,
  statusesForOrderView,
} from "@/lib/orders/filters";

describe("parseOrderListView", () => {
  it("defaults to active when the value is missing or unknown", () => {
    expect(parseOrderListView(undefined)).toBe("active");
    expect(parseOrderListView(null)).toBe("active");
    expect(parseOrderListView("paid-out")).toBe("active");
  });

  it("accepts every declared view and dispatching arrays", () => {
    for (const view of ORDER_LIST_VIEWS) {
      expect(parseOrderListView(view)).toBe(view);
      expect(parseOrderListView([view, "all"])).toBe(view);
    }
  });
});

describe("statusesForOrderView", () => {
  it("maps each view to its server-side statuses", () => {
    expect(statusesForOrderView("active")).toEqual(ACTIVE_ORDER_STATUSES);
    expect(statusesForOrderView("paid")).toEqual(["paid"]);
    expect(statusesForOrderView("cancelled")).toEqual(["cancelled"]);
    expect(statusesForOrderView("draft")).toEqual(["draft"]);
    expect(statusesForOrderView("all")).toBeNull();
  });

  it("returns a fresh active status array so callers cannot mutate the constant", () => {
    const first = statusesForOrderView("active");
    expect(first).not.toBe(ACTIVE_ORDER_STATUSES);
    first?.pop();
    expect(statusesForOrderView("active")).toEqual(ACTIVE_ORDER_STATUSES);
  });
});

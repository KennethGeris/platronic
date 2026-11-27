import { describe, expect, it } from "vitest";
import { getQuickStartProgress } from "@/lib/quick-start/progress";

describe("getQuickStartProgress", () => {
  it("starts at the restaurant step", () => {
    const progress = getQuickStartProgress({
      hasRestaurant: false,
      menuCount: 0,
      tableCount: 0,
      orderCount: 0,
      isPublished: true,
    });

    expect(progress.completed).toBe(0);
    expect(progress.total).toBe(5);
    expect(progress.percent).toBe(0);
    expect(progress.next).toBe("restaurant");
  });

  it("advances through menu, table, and QR steps in order", () => {
    const base = {
      hasRestaurant: true,
      menuCount: 1,
      tableCount: 1,
      orderCount: 0,
      isPublished: true,
    };

    expect(
      getQuickStartProgress({ ...base, menuCount: 0 }).next,
    ).toBe("menu");
    expect(
      getQuickStartProgress({ ...base, tableCount: 0 }).next,
    ).toBe("table");
    expect(
      getQuickStartProgress({ ...base, isPublished: false }).next,
    ).toBe("qr");
  });

  it("requires a real order for the final step", () => {
    const progress = getQuickStartProgress({
      hasRestaurant: true,
      menuCount: 2,
      tableCount: 3,
      orderCount: 0,
      isPublished: true,
    });

    expect(progress.completed).toBe(4);
    expect(progress.percent).toBe(80);
    expect(progress.next).toBe("testOrder");
  });

  it("is complete only when every step has real data", () => {
    const progress = getQuickStartProgress({
      hasRestaurant: true,
      menuCount: 1,
      tableCount: 1,
      orderCount: 1,
      isPublished: true,
    });

    expect(progress.steps).toEqual({
      restaurant: true,
      menu: true,
      table: true,
      qr: true,
      testOrder: true,
    });
    expect(progress.completed).toBe(5);
    expect(progress.percent).toBe(100);
    expect(progress.next).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { aggregateReport } from "@/lib/reports/aggregate";
import {
  parseReportRange,
  parseReportSort,
  reportWindow,
} from "@/lib/reports/schemas";
import type { ReportSource, ReportWindow } from "@/lib/reports/types";

const window: ReportWindow = {
  from: new Date("2026-11-21T00:00:00.000Z"),
  to: new Date("2026-11-27T18:00:00.000Z"),
};

const source: ReportSource = {
  orders: [
    {
      id: "paid-1",
      status: "paid",
      tax_cents: 150,
      total_cents: 1650,
      created_at: "2026-11-27T12:00:00.000Z",
    },
    {
      id: "paid-2",
      status: "paid",
      tax_cents: 250,
      total_cents: 2750,
      created_at: "2026-11-22T12:00:00.000Z",
    },
    {
      id: "draft",
      status: "draft",
      tax_cents: 500,
      total_cents: 5500,
      created_at: "2026-11-27T13:00:00.000Z",
    },
    {
      id: "old-paid",
      status: "paid",
      tax_cents: 999,
      total_cents: 9999,
      created_at: "2026-11-20T23:59:00.000Z",
    },
  ],
  payments: [
    {
      id: "pay-1",
      order_id: "paid-1",
      method: "card",
      amount_cents: 1650,
      status: "completed",
      created_at: "2026-11-27T12:01:00.000Z",
    },
    {
      id: "pay-2",
      order_id: "paid-2",
      method: "cash",
      amount_cents: 2750,
      status: "completed",
      created_at: "2026-11-22T12:01:00.000Z",
    },
    {
      id: "pay-refunded",
      order_id: "paid-2",
      method: "card",
      amount_cents: 2750,
      status: "refunded",
      created_at: "2026-11-22T12:02:00.000Z",
    },
    {
      id: "pay-draft",
      order_id: "draft",
      method: "card",
      amount_cents: 5500,
      status: "completed",
      created_at: "2026-11-27T13:01:00.000Z",
    },
  ],
  orderItems: [
    {
      id: "line-1",
      order_id: "paid-1",
      menu_item_id: "item-a",
      name_en: "Pizza",
      name_fr: "Pizza",
      quantity: 2,
      line_total_cents: 1200,
    },
    {
      id: "line-2",
      order_id: "paid-2",
      menu_item_id: "item-a",
      name_en: "Pizza",
      name_fr: "Pizza",
      quantity: 1,
      line_total_cents: 600,
    },
    {
      id: "line-3",
      order_id: "paid-2",
      menu_item_id: "item-b",
      name_en: "Coffee",
      name_fr: "Café",
      quantity: 3,
      line_total_cents: 900,
    },
    {
      id: "line-4",
      order_id: "draft",
      menu_item_id: "item-c",
      name_en: "Cake",
      name_fr: "Gâteau",
      quantity: 5,
      line_total_cents: 5000,
    },
  ],
  inventory: [
    {
      id: "stock-1",
      name: "Flour",
      quantity: 2,
      low_stock_threshold: 5,
      unit: "kg",
    },
    {
      id: "stock-2",
      name: "Salt",
      quantity: 10,
      low_stock_threshold: 2,
      unit: "kg",
    },
    {
      id: "stock-3",
      name: "Sugar",
      quantity: 3,
      low_stock_threshold: 3,
      unit: "kg",
    },
  ],
};

describe("report ranges", () => {
  it("parses supported ranges and falls back to today", () => {
    expect(parseReportRange("7d")).toBe("7d");
    expect(parseReportRange("30d")).toBe("30d");
    expect(parseReportRange("all")).toBe("today");
    expect(parseReportRange(undefined)).toBe("today");
  });

  it("falls back from unknown menu item sorts to best sellers", () => {
    expect(parseReportSort("quantity-asc")).toBe("quantity-asc");
    expect(parseReportSort("all")).toBe("revenue-desc");
    expect(parseReportSort(undefined)).toBe("revenue-desc");
  });

  it("uses UTC day boundaries and ends at the current instant", () => {
    const now = new Date("2026-11-27T18:45:00.000Z");
    expect(reportWindow("today", now)).toEqual({
      from: new Date("2026-11-27T00:00:00.000Z"),
      to: now,
    });
    expect(reportWindow("7d", now).from.toISOString()).toBe(
      "2026-11-21T00:00:00.000Z",
    );
    expect(reportWindow("30d", now).from.toISOString()).toBe(
      "2026-10-29T00:00:00.000Z",
    );
  });

  it("uses the restaurant's local midnight when a timezone is supplied", () => {
    const now = new Date("2026-11-27T18:45:00.000Z");
    // Toronto is UTC-5 in November, so local midnight is 05:00Z.
    expect(
      reportWindow("today", now, "America/Toronto").from.toISOString(),
    ).toBe("2026-11-27T05:00:00.000Z");
    expect(
      reportWindow("7d", now, "America/Toronto").from.toISOString(),
    ).toBe("2026-11-21T05:00:00.000Z");
  });
});

describe("aggregateReport", () => {
  it("totals only paid orders and completed payments in the window", () => {
    const report = aggregateReport(source, window);

    expect(report.paidOrderCount).toBe(2);
    expect(report.grossSalesCents).toBe(4400);
    expect(report.taxCollectedCents).toBe(400);
    expect(report.salesByMethod).toEqual([
      { method: "cash", amountCents: 2750 },
      { method: "card", amountCents: 1650 },
      { method: "interac", amountCents: 0 },
      { method: "other", amountCents: 0 },
    ]);
    expect(report.from).toBe(window.from.toISOString());
    expect(report.to).toBe(window.to.toISOString());
  });

  it("groups top items by menu item and sorts by revenue", () => {
    const report = aggregateReport(source, window);

    expect(report.topItems).toEqual([
      {
        id: "item-a",
        nameEn: "Pizza",
        nameFr: "Pizza",
        quantity: 3,
        revenueCents: 1800,
        orderCount: 2,
      },
      {
        id: "item-b",
        nameEn: "Coffee",
        nameFr: "Café",
        quantity: 3,
        revenueCents: 900,
        orderCount: 1,
      },
    ]);
  });

  it("exposes all item metrics and sorts them by the requested field", () => {
    const report = aggregateReport(source, window);

    expect(report.menuItemMetrics).toEqual(report.topItems);
    expect(
      aggregateReport(source, window, "revenue-asc").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-b", "item-a"]);
    expect(
      aggregateReport(source, window, "quantity-asc").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-b", "item-a"]);
    expect(
      aggregateReport(source, window, "name-asc").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-b", "item-a"]);
  });

  it("summarizes low stock using the shared threshold rule", () => {
    const report = aggregateReport(source, window);

    expect(report.lowStock.map((item) => item.name)).toEqual(["Flour", "Sugar"]);
  });

  it("returns empty collections when there are no matching rows", () => {
    const report = aggregateReport(
      { orders: [], payments: [], orderItems: [], inventory: [] },
      window,
    );

    expect(report.paidOrderCount).toBe(0);
    expect(report.grossSalesCents).toBe(0);
    expect(report.taxCollectedCents).toBe(0);
    expect(report.topItems).toEqual([]);
    expect(report.menuItemMetrics).toEqual([]);
    expect(report.lowStock).toEqual([]);
  });
});

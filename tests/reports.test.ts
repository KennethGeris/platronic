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
      tip_cents: 100,
      total_cents: 1650,
      created_at: "2026-11-27T12:00:00.000Z",
    },
    {
      id: "paid-2",
      status: "paid",
      tax_cents: 250,
      tip_cents: 200,
      total_cents: 2750,
      created_at: "2026-11-22T12:00:00.000Z",
    },
    {
      id: "draft",
      status: "draft",
      tax_cents: 500,
      tip_cents: 0,
      total_cents: 5500,
      created_at: "2026-11-27T13:00:00.000Z",
    },
    {
      id: "served",
      status: "served",
      tax_cents: 100,
      tip_cents: 0,
      total_cents: 1100,
      created_at: "2026-11-27T14:00:00.000Z",
    },
    {
      id: "cancelled",
      status: "cancelled",
      tax_cents: 250,
      tip_cents: 200,
      total_cents: 2750,
      created_at: "2026-11-27T15:00:00.000Z",
    },
    {
      id: "old-paid",
      status: "paid",
      tax_cents: 999,
      tip_cents: 500,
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
      // Settled after the period ended; the order still belongs to it.
      created_at: "2026-11-28T00:02:00.000Z",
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
    {
      id: "line-5",
      order_id: "served",
      menu_item_id: "item-d",
      name_en: "Tea",
      name_fr: "Thé",
      quantity: 2,
      line_total_cents: 800,
    },
    {
      id: "line-6",
      order_id: "cancelled",
      menu_item_id: "item-e",
      name_en: "Soup",
      name_fr: "Soupe",
      quantity: 1,
      line_total_cents: 600,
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
  tables: [
    { id: "t1", label: "T1", is_active: true },
    { id: "t2", label: "T2", is_active: true },
  ],
  sessions: [
    {
      id: "s1",
      table_id: "t1",
      status: "closed",
      opened_at: "2026-11-22T12:00:00.000Z",
      closed_at: "2026-11-22T13:30:00.000Z",
    },
    {
      id: "s2",
      table_id: "t1",
      status: "open",
      opened_at: "2026-11-27T17:00:00.000Z",
      closed_at: null,
    },
    {
      id: "s3",
      table_id: "t2",
      status: "closed",
      opened_at: "2026-11-27T10:00:00.000Z",
      closed_at: "2026-11-27T10:45:00.000Z",
    },
    {
      id: "s-old",
      table_id: "t1",
      status: "closed",
      opened_at: "2026-11-20T10:00:00.000Z",
      closed_at: "2026-11-20T11:00:00.000Z",
    },
  ],
  reservations: [
    {
      id: "r1",
      table_id: "t1",
      status: "seated",
      reserved_at: "2026-11-22T12:00:00.000Z",
    },
    {
      id: "r2",
      table_id: "t2",
      status: "cancelled",
      reserved_at: "2026-11-27T10:00:00.000Z",
    },
    {
      id: "r3",
      table_id: "t2",
      status: "confirmed",
      reserved_at: "2026-11-28T12:00:00.000Z",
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
  it("counts placed orders separately while totaling only paid sales", () => {
    const report = aggregateReport(source, window);

    expect(report.orderCount).toBe(3);
    expect(report.openOrderCount).toBe(1);
    expect(report.paidOrderCount).toBe(2);
    expect(report.grossSalesCents).toBe(4400);
    expect(report.taxCollectedCents).toBe(400);
    expect(report.tipsCollectedCents).toBe(300);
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
      {
        id: "item-d",
        nameEn: "Tea",
        nameFr: "Thé",
        quantity: 2,
        revenueCents: 0,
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
    ).toEqual(["item-d", "item-b", "item-a"]);
    expect(
      aggregateReport(source, window, "quantity-asc").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-d", "item-b", "item-a"]);
    expect(
      aggregateReport(source, window, "name-asc").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-b", "item-a", "item-d"]);
  });

  it("sorts item names using the active locale", () => {
    const localeSource: ReportSource = {
      orders: [
        {
          id: "locale-order",
          status: "paid",
          tax_cents: 0,
          tip_cents: 0,
          total_cents: 200,
          created_at: "2026-11-27T12:00:00.000Z",
        },
      ],
      payments: [],
      orderItems: [
        {
          id: "locale-line-a",
          order_id: "locale-order",
          menu_item_id: "item-apple",
          name_en: "Apple Pie",
          name_fr: "Tarte aux pommes",
          quantity: 1,
          line_total_cents: 100,
        },
        {
          id: "locale-line-b",
          order_id: "locale-order",
          menu_item_id: "item-cake",
          name_en: "Cake",
          name_fr: "Gâteau",
          quantity: 1,
          line_total_cents: 100,
        },
      ],
      inventory: [],
      tables: [],
      sessions: [],
      reservations: [],
    };

    expect(
      aggregateReport(localeSource, window, "name-asc", "en").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-apple", "item-cake"]);
    expect(
      aggregateReport(localeSource, window, "name-asc", "fr").menuItemMetrics.map(
        (item) => item.id,
      ),
    ).toEqual(["item-cake", "item-apple"]);
  });

  it("summarizes table seatings, bookings, and stay durations", () => {
    const report = aggregateReport(source, window);

    expect(report.tableMetrics).toEqual([
      {
        id: "t1",
        label: "T1",
        sessionCount: 2,
        reservationCount: 1,
        averageStayMinutes: 75,
        totalStayMinutes: 150,
      },
      {
        id: "t2",
        label: "T2",
        sessionCount: 1,
        reservationCount: 0,
        averageStayMinutes: 45,
        totalStayMinutes: 45,
      },
    ]);
  });

  it("summarizes low stock using the shared threshold rule", () => {
    const report = aggregateReport(source, window);

    expect(report.lowStock.map((item) => item.name)).toEqual(["Flour", "Sugar"]);
  });

  it("returns empty collections when there are no matching rows", () => {
    const report = aggregateReport(
      {
        orders: [],
        payments: [],
        orderItems: [],
        inventory: [],
        tables: [],
        sessions: [],
        reservations: [],
      },
      window,
    );

    expect(report.orderCount).toBe(0);
    expect(report.openOrderCount).toBe(0);
    expect(report.paidOrderCount).toBe(0);
    expect(report.grossSalesCents).toBe(0);
    expect(report.taxCollectedCents).toBe(0);
    expect(report.tipsCollectedCents).toBe(0);
    expect(report.topItems).toEqual([]);
    expect(report.menuItemMetrics).toEqual([]);
    expect(report.lowStock).toEqual([]);
    expect(report.tableMetrics).toEqual([]);
  });
});

import { isLowStock } from "@/lib/inventory/stock";
import type { PaymentMethod } from "@/types/database";
import {
  PAYMENT_METHODS,
  type MenuItemMetric,
  type ReportSort,
  type ReportSource,
  type ReportSummary,
  type ReportWindow,
  type TopMenuItem,
} from "./types";

const TOP_ITEM_LIMIT = 5;

function isInWindow(timestamp: string, window: ReportWindow): boolean {
  const value = Date.parse(timestamp);
  return (
    Number.isFinite(value) &&
    value >= window.from.getTime() &&
    value <= window.to.getTime()
  );
}

function compareMenuItems(
  a: MenuItemMetric,
  b: MenuItemMetric,
  sort: ReportSort,
): number {
  const direction = sort.endsWith("-asc") ? 1 : -1;
  const primary = sort.startsWith("name")
    ? a.nameEn.localeCompare(b.nameEn)
    : sort.startsWith("quantity")
      ? (a.quantity - b.quantity) * direction
      : (a.revenueCents - b.revenueCents) * direction;
  const secondary = sort.startsWith("revenue")
    ? b.quantity - a.quantity
    : sort.startsWith("quantity")
      ? direction === -1
        ? b.revenueCents - a.revenueCents
        : a.revenueCents - b.revenueCents
      : b.quantity - a.quantity;
  return (
    primary || secondary || a.nameEn.localeCompare(b.nameEn) || a.id.localeCompare(b.id)
  );
}

function sortMenuItems(
  items: MenuItemMetric[],
  sort: ReportSort,
): MenuItemMetric[] {
  return [...items].sort((a, b) => compareMenuItems(a, b, sort));
}

/**
 * Pure aggregation over already tenant-scoped rows. Money stays in integer
 * cents; formatting is left to the CAD helper in the UI.
 */
export function aggregateReport(
  source: ReportSource,
  window: ReportWindow,
  sort: ReportSort = "revenue-desc",
): ReportSummary {
  const paidOrders = source.orders.filter(
    (order) => order.status === "paid" && isInWindow(order.created_at, window),
  );
  const paidOrderIds = new Set(paidOrders.map((order) => order.id));

  const grossSalesCents = paidOrders.reduce(
    (sum, order) => sum + order.total_cents,
    0,
  );
  const taxCollectedCents = paidOrders.reduce(
    (sum, order) => sum + order.tax_cents,
    0,
  );

  const totalsByMethod = new Map<PaymentMethod, number>(
    PAYMENT_METHODS.map((method) => [method, 0]),
  );
  for (const payment of source.payments) {
    if (
      payment.status !== "completed" ||
      !paidOrderIds.has(payment.order_id) ||
      !isInWindow(payment.created_at, window)
    ) {
      continue;
    }
    totalsByMethod.set(
      payment.method,
      (totalsByMethod.get(payment.method) ?? 0) + payment.amount_cents,
    );
  }

  type MetricDraft = MenuItemMetric & { orderIds: Set<string> };
  const itemsById = new Map<string, MetricDraft>();
  for (const item of source.orderItems) {
    if (!paidOrderIds.has(item.order_id)) {
      continue;
    }
    const key = item.menu_item_id ?? item.id;
    const current = itemsById.get(key) ?? {
      id: key,
      nameEn: item.name_en,
      nameFr: item.name_fr,
      quantity: 0,
      revenueCents: 0,
      orderCount: 0,
      orderIds: new Set<string>(),
    };
    current.quantity += item.quantity;
    current.revenueCents += item.line_total_cents;
    current.orderIds.add(item.order_id);
    itemsById.set(key, current);
  }

  const metrics: MenuItemMetric[] = [...itemsById.values()].map(
    ({ orderIds, ...metric }) => ({ ...metric, orderCount: orderIds.size }),
  );
  const menuItemMetrics = sortMenuItems(metrics, sort);
  const topItems: TopMenuItem[] = sortMenuItems(
    metrics,
    "revenue-desc",
  ).slice(0, TOP_ITEM_LIMIT);

  const lowStock = source.inventory
    .filter((item) => isLowStock(item.quantity, item.low_stock_threshold))
    .sort(
      (a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name),
    );

  return {
    paidOrderCount: paidOrders.length,
    grossSalesCents,
    taxCollectedCents,
    salesByMethod: PAYMENT_METHODS.map((method) => ({
      method,
      amountCents: totalsByMethod.get(method) ?? 0,
    })),
    topItems,
    menuItemMetrics,
    lowStock,
    from: window.from.toISOString(),
    to: window.to.toISOString(),
  };
}

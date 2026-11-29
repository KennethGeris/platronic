import { localizedText } from "@/lib/i18n/localized";
import { isLowStock } from "@/lib/inventory/stock";
import type { PaymentMethod } from "@/types/database";
import {
  PAYMENT_METHODS,
  type MenuItemMetric,
  type ReportSort,
  type ReportSource,
  type ReportSummary,
  type ReportWindow,
  type TableMetric,
  type TopMenuItem,
} from "./types";

const TOP_ITEM_LIMIT = 5;

/** Drafts and cancellations are not real orders; every other status is. */
const COUNTABLE_ORDER_STATUSES = new Set([
  "placed",
  "preparing",
  "ready",
  "served",
  "paid",
]);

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
  compareNames: (a: MenuItemMetric, b: MenuItemMetric) => number,
): number {
  const direction = sort.endsWith("-asc") ? 1 : -1;
  const primary = sort.startsWith("name")
    ? compareNames(a, b)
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
  return primary || secondary || compareNames(a, b) || a.id.localeCompare(b.id);
}

function sortMenuItems(
  items: MenuItemMetric[],
  sort: ReportSort,
  locale: string,
): MenuItemMetric[] {
  const isFrench = locale.startsWith("fr");
  const collator = new Intl.Collator(isFrench ? "fr-CA" : "en-CA");
  const compareNames = (a: MenuItemMetric, b: MenuItemMetric) =>
    collator.compare(
      localizedText(a.nameEn, a.nameFr, isFrench),
      localizedText(b.nameEn, b.nameFr, isFrench),
    );
  return [...items].sort((a, b) => compareMenuItems(a, b, sort, compareNames));
}

function parseTimestamp(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function aggregateTableMetrics(
  source: ReportSource,
  window: ReportWindow,
): TableMetric[] {
  const labels = new Map(
    source.tables.map((table) => [table.id, table.label]),
  );
  const drafts = new Map<
    string,
    {
      sessionCount: number;
      reservationCount: number;
      totalStayMs: number;
    }
  >();

  const draftFor = (tableId: string) => {
    let draft = drafts.get(tableId);
    if (!draft) {
      draft = {
        sessionCount: 0,
        reservationCount: 0,
        totalStayMs: 0,
      };
      drafts.set(tableId, draft);
    }
    return draft;
  };

  for (const session of source.sessions) {
    if (!session.table_id || !isInWindow(session.opened_at, window)) {
      continue;
    }
    const openedAt = parseTimestamp(session.opened_at);
    if (openedAt === null) {
      continue;
    }
    const draft = draftFor(session.table_id);
    draft.sessionCount += 1;

    // Open sessions contribute their elapsed time so an active table is not
    // invisible in the stay report; closing times in the future are clamped.
    const closedAt = session.closed_at
      ? parseTimestamp(session.closed_at)
      : window.to.getTime();
    if (closedAt !== null) {
      draft.totalStayMs += Math.max(
        0,
        Math.min(closedAt, window.to.getTime()) - openedAt,
      );
    }
  }

  for (const reservation of source.reservations) {
    if (
      !reservation.table_id ||
      reservation.status === "cancelled" ||
      !isInWindow(reservation.reserved_at, window)
    ) {
      continue;
    }
    draftFor(reservation.table_id).reservationCount += 1;
  }

  return [...drafts.entries()]
    .map(([id, draft]) => ({
      id,
      label: labels.get(id) ?? id,
      sessionCount: draft.sessionCount,
      reservationCount: draft.reservationCount,
      totalStayMinutes: Math.round(draft.totalStayMs / 60_000),
      averageStayMinutes: draft.sessionCount
        ? Math.round(draft.totalStayMs / draft.sessionCount / 60_000)
        : null,
    }))
    .sort(
      (a, b) =>
        b.sessionCount - a.sessionCount ||
        b.reservationCount - a.reservationCount ||
        a.label.localeCompare(b.label) ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Pure aggregation over already tenant-scoped rows. Money stays in integer
 * cents; formatting is left to the CAD helper in the UI.
 */
export function aggregateReport(
  source: ReportSource,
  window: ReportWindow,
  sort: ReportSort = "revenue-desc",
  locale = "en",
): ReportSummary {
  const countableOrders = source.orders.filter(
    (order) =>
      COUNTABLE_ORDER_STATUSES.has(order.status) &&
      isInWindow(order.created_at, window),
  );
  const countableOrderIds = new Set(countableOrders.map((order) => order.id));
  const paidOrders = countableOrders.filter((order) => order.status === "paid");
  const paidOrderIds = new Set(paidOrders.map((order) => order.id));

  const grossSalesCents = paidOrders.reduce(
    (sum, order) => sum + order.total_cents,
    0,
  );
  const taxCollectedCents = paidOrders.reduce(
    (sum, order) => sum + order.tax_cents,
    0,
  );
  const tipsCollectedCents = paidOrders.reduce(
    (sum, order) => sum + (order.tip_cents ?? 0),
    0,
  );

  const totalsByMethod = new Map<PaymentMethod, number>(
    PAYMENT_METHODS.map((method) => [method, 0]),
  );
  for (const payment of source.payments) {
    // Payments are loaded by paid order id, not by tender timestamp: an order
    // placed near midnight can be paid just after the window closes.
    if (payment.status !== "completed" || !paidOrderIds.has(payment.order_id)) {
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
    if (!countableOrderIds.has(item.order_id)) {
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
    // Items from unpaid orders still show demand, but only completed tenders
    // contribute to the revenue column.
    if (paidOrderIds.has(item.order_id)) {
      current.revenueCents += item.line_total_cents;
    }
    current.orderIds.add(item.order_id);
    itemsById.set(key, current);
  }

  const metrics: MenuItemMetric[] = [...itemsById.values()].map(
    ({ orderIds, ...metric }) => ({ ...metric, orderCount: orderIds.size }),
  );
  const menuItemMetrics = sortMenuItems(metrics, sort, locale);
  const topItems: TopMenuItem[] = sortMenuItems(
    metrics,
    "revenue-desc",
    locale,
  ).slice(0, TOP_ITEM_LIMIT);

  const lowStock = source.inventory
    .filter((item) => isLowStock(item.quantity, item.low_stock_threshold))
    .sort(
      (a, b) => a.quantity - b.quantity || a.name.localeCompare(b.name),
    );

  return {
    orderCount: countableOrders.length,
    openOrderCount: countableOrders.length - paidOrders.length,
    paidOrderCount: paidOrders.length,
    grossSalesCents,
    taxCollectedCents,
    tipsCollectedCents,
    salesByMethod: PAYMENT_METHODS.map((method) => ({
      method,
      amountCents: totalsByMethod.get(method) ?? 0,
    })),
    topItems,
    menuItemMetrics,
    lowStock,
    tableMetrics: aggregateTableMetrics(source, window),
    from: window.from.toISOString(),
    to: window.to.toISOString(),
  };
}

import "server-only";

import { createIdempotencyKey } from "@/lib/payments/types";
import type {
  PosAdapter,
  PosAdapterMode,
  PosExportDocument,
  PosExportFormat,
  PosOrderExport,
} from "./types";

export const POS_CSV_COLUMNS = [
  "idempotency_key",
  "order_id",
  "order_number",
  "restaurant_id",
  "order_type",
  "status",
  "currency",
  "created_at",
  "paid_at",
  "table_label",
  "item_id",
  "item_name",
  "item_sku",
  "quantity",
  "unit_price_cents",
  "line_total_cents",
  "subtotal_cents",
  "tax_cents",
  "tip_cents",
  "total_cents",
  "payment_method",
  "payment_status",
  "payment_reference",
  "payment_amount_cents",
  "notes",
] as const;

/**
 * Quote every field, double embedded quotes, and prefix spreadsheet formulas
 * so pasted CSV files cannot execute commands in a POS or spreadsheet app.
 */
export function escapeCsvField(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const cleaned = text.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,
    "",
  );
  const guarded = /^\s*[=+\-@]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return `"${guarded.replace(/"/g, '""')}"`;
}

/**
 * Stable for the same paid orders, so a pilot import can be replayed safely.
 * Every exported field participates: two different item names or line totals
 * must never share an idempotency key just because the item count is the same.
 */
export function createPosExportIdempotencyKey(
  orders: readonly PosOrderExport[],
): string {
  const fingerprint = JSON.stringify(
    orders.map((order) => ({
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      restaurantId: order.restaurantId,
      orderType: order.orderType,
      status: order.status,
      currency: order.currency,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      tableId: order.tableId,
      tableLabel: order.tableLabel,
      subtotalCents: order.subtotalCents,
      taxCents: order.taxCents,
      tipCents: order.tipCents,
      totalCents: order.totalCents,
      notes: order.notes,
      payment: order.payment,
      items: order.items.map((item) => ({
        id: item.id,
        name: item.name,
        sku: item.sku,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        lineTotalCents: item.lineTotalCents,
        notes: item.notes,
      })),
    })),
  );
  return createIdempotencyKey("pos-export", fingerprint);
}

export function buildPosExportDocument(
  orders: readonly PosOrderExport[],
  options: { format?: PosExportFormat } = {},
  adapter: PosAdapterMode = "export",
): PosExportDocument {
  return {
    schemaVersion: 2,
    adapter,
    format: options.format ?? "json",
    generatedAt: new Date().toISOString(),
    idempotencyKey: createPosExportIdempotencyKey(orders),
    count: orders.length,
    orders: [...orders],
  };
}

function toCsv(document: PosExportDocument): string {
  const rows = [POS_CSV_COLUMNS.join(",")];

  for (const order of document.orders) {
    const items = order.items.length > 0 ? order.items : [null];

    for (const item of items) {
      rows.push(
        [
          document.idempotencyKey,
          order.orderId,
          order.orderNumber,
          order.restaurantId,
          order.orderType,
          order.status,
          order.currency,
          order.createdAt,
          order.paidAt,
          order.tableLabel ?? "",
          item?.id ?? "",
          item?.name ?? "",
          item?.sku ?? "",
          item?.quantity ?? 0,
          item?.unitPriceCents ?? 0,
          item?.lineTotalCents ?? order.subtotalCents,
          order.subtotalCents,
          order.taxCents,
          order.tipCents,
          order.totalCents,
          order.payment.method,
          order.payment.status,
          order.payment.providerRef ?? "",
          order.payment.amountCents,
          item?.notes ?? order.notes ?? "",
        ]
          .map(escapeCsvField)
          .join(","),
      );
    }
  }

  return `${rows.join("\r\n")}\r\n`;
}

/** JSON/CSV handoff adapter for a pilot POS. It performs no network calls. */
export const jsonCsvPosAdapter: PosAdapter = {
  id: "export",

  async exportOrders(orders, options) {
    const format = options?.format ?? "json";
    if (format !== "json" && format !== "csv") {
      return {
        ok: false,
        error: { code: "invalid_format", message: "Unsupported export format." },
      };
    }

    try {
      const document = buildPosExportDocument(orders, { format }, "export");
      if (format === "json") {
        return {
          ok: true,
          format,
          contentType: "application/json; charset=utf-8",
          body: JSON.stringify(document, null, 2),
          filename: `platoric-pos-orders-${document.idempotencyKey}.json`,
          idempotencyKey: document.idempotencyKey,
          count: document.count,
        };
      }

      return {
        ok: true,
        format,
        contentType: "text/csv; charset=utf-8",
        body: toCsv(document),
        filename: `platoric-pos-orders-${document.idempotencyKey}.csv`,
        idempotencyKey: document.idempotencyKey,
        count: document.count,
      };
    } catch {
      return {
        ok: false,
        error: {
          code: "serialization_error",
          message: "Could not build the POS export.",
        },
      };
    }
  },
};

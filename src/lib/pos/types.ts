import type {
  OrderType,
  PaymentMethod,
  PaymentStatus,
} from "@/types/database";

export type PosExportFormat = "json" | "csv";
export type PosAdapterMode = "demo" | "export";

export type PosExportLineItem = {
  id: string;
  name: string;
  sku: string | null;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  notes: string | null;
};

export type PosExportPayment = {
  method: PaymentMethod;
  providerRef: string | null;
  amountCents: number;
  status: PaymentStatus;
};

/** Paid orders only. No cardholder data is part of this shape. */
export type PosOrderExport = {
  orderId: string;
  orderNumber: number;
  restaurantId: string;
  orderType: OrderType;
  status: "paid";
  currency: "CAD";
  createdAt: string;
  paidAt: string;
  tableId: string | null;
  tableLabel: string | null;
  subtotalCents: number;
  taxCents: number;
  tipCents: number;
  totalCents: number;
  notes: string | null;
  payment: PosExportPayment;
  items: readonly PosExportLineItem[];
};

export type PosExportDocument = {
  schemaVersion: 2;
  adapter: PosAdapterMode;
  format: PosExportFormat;
  generatedAt: string;
  idempotencyKey: string;
  count: number;
  orders: readonly PosOrderExport[];
};

export type PosAdapterErrorCode =
  | "invalid_format"
  | "serialization_error";

export type PosAdapterError = {
  code: PosAdapterErrorCode;
  message: string;
};

export type PosExportResult =
  | {
      ok: true;
      format: PosExportFormat;
      contentType: string;
      body: string;
      filename: string;
      idempotencyKey: string;
      count: number;
    }
  | { ok: false; error: PosAdapterError };

export interface PosAdapter {
  readonly id: PosAdapterMode;
  exportOrders(
    orders: readonly PosOrderExport[],
    options?: { format?: PosExportFormat },
  ): Promise<PosExportResult>;
}

/** Shared, serializable types for the reports surface. */

import type {
  InventoryItemRow,
  OrderItemRow,
  OrderRow,
  PaymentMethod,
  PaymentRow,
} from "@/types/database";

export const REPORT_RANGES = ["today", "7d", "30d"] as const;
export type ReportRange = (typeof REPORT_RANGES)[number];

export const REPORT_SORTS = [
  "revenue-desc",
  "revenue-asc",
  "quantity-desc",
  "quantity-asc",
  "name-asc",
] as const;
export type ReportSort = (typeof REPORT_SORTS)[number];

export const PAYMENT_METHODS = ["cash", "card", "interac", "other"] as const;

export type ReportWindow = { from: Date; to: Date };

export type ReportOrder = Pick<
  OrderRow,
  "id" | "status" | "tax_cents" | "total_cents" | "created_at"
>;
export type ReportPayment = Pick<
  PaymentRow,
  "id" | "order_id" | "method" | "amount_cents" | "status" | "created_at"
>;
export type ReportOrderItem = Pick<
  OrderItemRow,
  | "id"
  | "order_id"
  | "menu_item_id"
  | "name_en"
  | "name_fr"
  | "quantity"
  | "line_total_cents"
>;
export type ReportInventoryItem = Pick<
  InventoryItemRow,
  "id" | "name" | "quantity" | "low_stock_threshold" | "unit"
>;

/** Raw tenant-scoped rows handed to the pure aggregation functions. */
export type ReportSource = {
  orders: ReportOrder[];
  payments: ReportPayment[];
  orderItems: ReportOrderItem[];
  inventory: ReportInventoryItem[];
};

export type SalesByMethod = {
  method: PaymentMethod;
  amountCents: number;
};

export type MenuItemMetric = {
  id: string;
  nameEn: string;
  nameFr: string;
  quantity: number;
  revenueCents: number;
  orderCount: number;
};

export type TopMenuItem = MenuItemMetric;

export type LowStockItem = ReportInventoryItem;

export type ReportSummary = {
  paidOrderCount: number;
  grossSalesCents: number;
  taxCollectedCents: number;
  salesByMethod: SalesByMethod[];
  topItems: TopMenuItem[];
  menuItemMetrics: MenuItemMetric[];
  lowStock: LowStockItem[];
  from: string;
  to: string;
};

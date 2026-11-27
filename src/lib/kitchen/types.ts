import type {
  DiningTableRow,
  OrderItemRow,
  OrderRow,
} from "@/types/database";

/** Tickets the kitchen display keeps on screen. */
export const ACTIVE_KITCHEN_STATUSES = [
  "placed",
  "preparing",
  "ready",
] as const;

export type ActiveKitchenStatus = (typeof ACTIVE_KITCHEN_STATUSES)[number];

/** The only target statuses this board is allowed to write. */
export const KITCHEN_TARGET_STATUSES = [
  "preparing",
  "ready",
  "served",
] as const;

export type KitchenTargetStatus = (typeof KITCHEN_TARGET_STATUSES)[number];

/** Minimal, serializable item data needed on a ticket. */
export type KitchenOrderItem = Pick<
  OrderItemRow,
  "id" | "order_id" | "name_en" | "name_fr" | "quantity" | "notes"
>;

export type KitchenTable = Pick<DiningTableRow, "id" | "restaurant_id" | "label">;

export type KitchenOrder = Pick<
  OrderRow,
  | "id"
  | "restaurant_id"
  | "order_number"
  | "table_id"
  | "order_type"
  | "status"
  | "notes"
  | "customer_name"
  | "customer_phone"
  | "created_at"
  | "updated_at"
> & {
  items: KitchenOrderItem[];
  tableLabel: string | null;
};

export type KitchenSnapshot = {
  orders: KitchenOrder[];
  tables: KitchenTable[];
};

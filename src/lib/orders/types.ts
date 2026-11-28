import type {
  DiningTableRow,
  MenuItemRow,
  MenuModifierRow,
  OrderItemRow,
  OrderRow,
} from "@/types/database";

export type OrderWithItems = OrderRow & {
  items: OrderItemRow[];
  /** Completed tenders recorded against this order, summed server-side. */
  paid_cents: number;
};

export type OrderableItem = Pick<
  MenuItemRow,
  "id" | "name_en" | "name_fr" | "price_cents" | "tax_rate_bps"
>;

export type OrderTable = Pick<DiningTableRow, "id" | "label">;

/** Minimal DTOs passed from the public menu page to its interactive client. */
export type PublicMenuItem = {
  id: string;
  categoryId: string | null;
  nameEn: string;
  nameFr: string;
  descriptionEn: string | null;
  descriptionFr: string | null;
  priceCents: number;
  taxRateBps: number | null;
  isAvailable: boolean;
};

export type PublicMenuCategory = {
  id: string;
  nameEn: string;
  nameFr: string;
};

/** Server-authoritative modifier row used for validation and pricing. */
export type ServerMenuModifier = Pick<
  MenuModifierRow,
  | "id"
  | "restaurant_id"
  | "menu_item_id"
  | "name_en"
  | "name_fr"
  | "price_delta_cents"
  | "is_default"
  | "remove_delta_cents"
  | "is_active"
>;

/**
 * A server-authoritative modifier with the delta actually applied to the line.
 * Default-on choices contribute 0 when kept and remove_delta_cents when removed.
 */
export type ResolvedModifier = ServerMenuModifier & {
  appliedDeltaCents: number;
};

/** Public DTO: IDs plus server-side cents, never a client-supplied price. */
export type PublicMenuModifier = {
  id: string;
  menuItemId: string;
  nameEn: string;
  nameFr: string;
  priceDeltaCents: number;
  isDefault: boolean;
  removeDeltaCents: number;
};

/**
 * Local type for the table added in migration 0007. `src/types/database.ts` is
 * generated and intentionally left untouched; this type is defined here until
 * the generated types are refreshed.
 */
export type OrderItemModifierRow = {
  id: string;
  restaurant_id: string;
  order_id: string;
  order_item_id: string;
  menu_modifier_id: string | null;
  name_en: string;
  name_fr: string;
  price_delta_cents: number;
  created_at: string;
};

export type OrderItemModifierInsert = Pick<
  OrderItemModifierRow,
  | "restaurant_id"
  | "order_id"
  | "order_item_id"
  | "menu_modifier_id"
  | "name_en"
  | "name_fr"
  | "price_delta_cents"
>;

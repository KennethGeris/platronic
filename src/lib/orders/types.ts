import type {
  DiningTableRow,
  MenuItemRow,
  OrderItemRow,
  OrderRow,
} from "@/types/database";

export type OrderWithItems = OrderRow & { items: OrderItemRow[] };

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
  isAvailable: boolean;
};

export type PublicMenuCategory = {
  id: string;
  nameEn: string;
  nameFr: string;
};

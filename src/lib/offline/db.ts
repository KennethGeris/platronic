import Dexie, { type Table } from "dexie";
import type {
  DiningTableRow,
  FloorPlanRow,
  FloorSectionRow,
  MenuCategoryRow,
  MenuItemRow,
  OrderRow,
  PaymentRow,
  ReservationRow,
  TableSessionRow,
} from "@/types/database";
import type { PublicMenuModifier } from "@/lib/orders/types";
import type { OutboxEntry } from "./queue-logic";

export type MenuSnapshot = {
  restaurantId: string;
  categories: MenuCategoryRow[];
  items: MenuItemRow[];
  modifiers: PublicMenuModifier[];
  cachedAt: string;
};

/** Read-only floor cache. Statuses may be stale; writes are server-authoritative. */
export type FloorSnapshot = {
  restaurantId: string;
  tables: DiningTableRow[];
  floorPlan?: FloorPlanRow | null;
  sections?: FloorSectionRow[];
  sessions?: TableSessionRow[];
  reservations?: ReservationRow[];
  orders?: OrderRow[];
  payments?: PaymentRow[];
  cachedAt: string;
};

class PlatoricOfflineDB extends Dexie {
  outbox!: Table<OutboxEntry, string>;
  menuSnapshots!: Table<MenuSnapshot, string>;
  floorSnapshots!: Table<FloorSnapshot, string>;

  constructor() {
    super("platoric-offline");
    this.version(1).stores({
      outbox: "id, createdAt, restaurantId, operation, nextAttemptAt",
      menuSnapshots: "restaurantId, cachedAt",
    });
    // Keep the existing stores in the v2 schema: omitting them would make
    // Dexie delete the tables (and every queued outbox row) on upgrade.
    this.version(2).stores({
      outbox: "id, createdAt, restaurantId, operation, nextAttemptAt",
      menuSnapshots: "restaurantId, cachedAt",
      floorSnapshots: "restaurantId, cachedAt",
    });
  }
}

let instance: PlatoricOfflineDB | undefined;

/** Lazily created so importing this module during SSR never opens IndexedDB. */
export function getOfflineDb(): PlatoricOfflineDB {
  instance ??= new PlatoricOfflineDB();
  return instance;
}

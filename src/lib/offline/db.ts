import Dexie, { type Table } from "dexie";
import type { MenuCategoryRow, MenuItemRow } from "@/types/database";
import type { OutboxEntry } from "./queue-logic";

export type MenuSnapshot = {
  restaurantId: string;
  categories: MenuCategoryRow[];
  items: MenuItemRow[];
  cachedAt: string;
};

class PlatoricOfflineDB extends Dexie {
  outbox!: Table<OutboxEntry, string>;
  menuSnapshots!: Table<MenuSnapshot, string>;

  constructor() {
    super("platoric-offline");
    this.version(1).stores({
      outbox: "id, createdAt, restaurantId, operation, nextAttemptAt",
      menuSnapshots: "restaurantId, cachedAt",
    });
  }
}

let instance: PlatoricOfflineDB | undefined;

/** Lazily created so importing this module during SSR never opens IndexedDB. */
export function getOfflineDb(): PlatoricOfflineDB {
  instance ??= new PlatoricOfflineDB();
  return instance;
}

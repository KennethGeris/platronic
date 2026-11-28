import type {
  DiningTableRow,
  FloorPlanRow,
  FloorSectionRow,
  OrderRow,
  PaymentRow,
  ReservationRow,
  TableSessionRow,
} from "@/types/database";

export type FloorSnapshot = {
  ready: boolean;
  plan: FloorPlanRow | null;
  sections: FloorSectionRow[];
  tables: DiningTableRow[];
  sessions: TableSessionRow[];
  reservations: ReservationRow[];
  orders: OrderRow[];
  payments: PaymentRow[];
};

export type SectionWrite = {
  name: string;
  color: string;
  sortOrder: number;
};

export type TablePlacementWrite = {
  id: string;
  label: string;
  seats: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: "round" | "rectangle";
  rotation: number;
  sectionIndex: number | null;
  isActive: boolean;
};

export type FloorPlanFormState = {
  success?: true;
  error?: "forbidden" | "invalidInput" | "conflict" | "generic";
};

export const EMPTY_FLOOR_SNAPSHOT: FloorSnapshot = {
  ready: false,
  plan: null,
  sections: [],
  tables: [],
  sessions: [],
  reservations: [],
  orders: [],
  payments: [],
};

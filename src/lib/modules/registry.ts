import type { MemberRole } from "@/types/database";

export const MODULE_IDS = [
  "dashboard",
  "orders",
  "floorPlan",
  "floor",
  "kitchen",
  "tables",
  "reservations",
  "menu",
  "inventory",
  "customers",
  "staff",
  "reports",
  "settings",
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];
export type ModuleGroup =
  | "groupOperations"
  | "groupConfiguration"
  | "groupCatalog"
  | "groupBusiness";

export type ModuleDefinition = {
  id: ModuleId;
  href: string;
  labelKey: string;
  group: ModuleGroup;
  allowedRoles: readonly MemberRole[];
  /** Core modules stay available even if a future tenant override disables others. */
  core: boolean;
  /** Placeholder until per-tenant module switches are backed by the database. */
  defaultEnabled: boolean;
  phase: string;
};

const frontOfHouse: readonly MemberRole[] = ["owner", "manager", "server", "cashier"];
const management: readonly MemberRole[] = ["owner", "manager"];

export const MODULES: readonly ModuleDefinition[] = [
  {
    id: "dashboard",
    href: "/dashboard",
    labelKey: "dashboard",
    group: "groupOperations",
    allowedRoles: frontOfHouse,
    core: true,
    defaultEnabled: true,
    phase: "1",
  },
  {
    id: "orders",
    href: "/orders",
    labelKey: "orders",
    group: "groupOperations",
    allowedRoles: frontOfHouse,
    core: false,
    defaultEnabled: true,
    phase: "3",
  },
  {
    id: "floorPlan",
    href: "/floor-plan",
    labelKey: "floorPlan",
    group: "groupConfiguration",
    allowedRoles: management,
    core: false,
    defaultEnabled: true,
    phase: "6",
  },
  {
    id: "floor",
    href: "/floor",
    labelKey: "floor",
    group: "groupOperations",
    allowedRoles: frontOfHouse,
    core: false,
    defaultEnabled: true,
    phase: "6",
  },
  {
    id: "kitchen",
    href: "/kitchen",
    labelKey: "kitchenDisplay",
    group: "groupOperations",
    allowedRoles: ["owner", "manager", "kitchen"],
    core: false,
    defaultEnabled: true,
    phase: "4",
  },
  {
    id: "tables",
    href: "/tables",
    labelKey: "tables",
    group: "groupConfiguration",
    allowedRoles: frontOfHouse,
    core: false,
    defaultEnabled: true,
    phase: "3",
  },
  {
    id: "reservations",
    href: "/reservations",
    labelKey: "reservations",
    group: "groupOperations",
    allowedRoles: ["owner", "manager", "server"],
    core: false,
    defaultEnabled: true,
    phase: "3",
  },
  {
    id: "menu",
    href: "/menu",
    labelKey: "menu",
    group: "groupCatalog",
    allowedRoles: frontOfHouse,
    core: false,
    defaultEnabled: true,
    phase: "2",
  },
  {
    id: "inventory",
    href: "/inventory",
    labelKey: "inventory",
    group: "groupCatalog",
    allowedRoles: management,
    core: false,
    defaultEnabled: true,
    phase: "2",
  },
  {
    id: "customers",
    href: "/customers",
    labelKey: "customers",
    group: "groupBusiness",
    allowedRoles: ["owner", "manager", "cashier"],
    core: false,
    defaultEnabled: true,
    phase: "4",
  },
  {
    id: "staff",
    href: "/staff",
    labelKey: "staff",
    group: "groupBusiness",
    allowedRoles: ["owner"],
    core: false,
    defaultEnabled: true,
    phase: "4",
  },
  {
    id: "reports",
    href: "/reports",
    labelKey: "reports",
    group: "groupBusiness",
    allowedRoles: management,
    core: false,
    defaultEnabled: true,
    phase: "4",
  },
  {
    id: "settings",
    href: "/settings",
    labelKey: "settings",
    group: "groupBusiness",
    allowedRoles: management,
    core: false,
    defaultEnabled: true,
    phase: "2",
  },
];

export const DEFAULT_ENABLED_MODULES: readonly ModuleId[] = MODULES.filter(
  (module) => module.defaultEnabled,
).map((module) => module.id);

export function isModuleId(value: unknown): value is ModuleId {
  return typeof value === "string" && (MODULE_IDS as readonly string[]).includes(value);
}

export function getModule(id: ModuleId): ModuleDefinition {
  const definition = MODULES.find((entry) => entry.id === id);
  if (!definition) {
    throw new Error(`Unknown module: ${id}`);
  }
  return definition;
}

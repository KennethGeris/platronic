import "server-only";

import { randomUUID } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import type {
  DiningTableRow,
  FloorPlanRow,
  FloorSectionRow,
  OrderRow,
  PaymentRow,
  ReservationRow,
  TableSessionRow,
} from "@/types/database";
import { reconcileFloorSections } from "./section-reconciliation";
import type {
  FloorSnapshot,
  SectionWrite,
  TablePlacementWrite,
} from "./types";

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Seed rows predate phase 6; keep the editor usable before layout is saved. */
function normalizeTable(row: DiningTableRow): DiningTableRow {
  return {
    ...row,
    floor_plan_id: row.floor_plan_id ?? null,
    section_id: row.section_id ?? null,
    x: numberOr(row.x, 40),
    y: numberOr(row.y, 40),
    width: numberOr(row.width, 96),
    height: numberOr(row.height, 72),
    shape: row.shape === "rectangle" ? "rectangle" : "round",
    rotation: numberOr(row.rotation, 0),
    is_active: row.is_active !== false,
  };
}

export async function getFloorSnapshot(tenantId: string): Promise<FloorSnapshot> {
  const supabase = await createClient();
  const since = new Date(Date.now() - 90 * 60_000).toISOString();

  const [planResult, sectionsResult, tablesResult, sessionsResult, reservationsResult, ordersResult, paymentsResult] =
    await Promise.all([
      supabase
        .from("floor_plans")
        .select("*")
        .eq("restaurant_id", tenantId)
        .maybeSingle(),
      supabase
        .from("floor_sections")
        .select("*")
        .eq("restaurant_id", tenantId)
        .order("sort_order", { ascending: true }),
      supabase
        .from("dining_tables")
        .select("*")
        .eq("restaurant_id", tenantId)
        .order("label", { ascending: true }),
      supabase
        .from("table_sessions")
        .select("*")
        .eq("restaurant_id", tenantId)
        .eq("status", "open")
        .order("opened_at", { ascending: false }),
      supabase
        .from("reservations")
        .select("*")
        .eq("restaurant_id", tenantId)
        .in("status", ["pending", "confirmed", "seated"])
        .gte("reserved_at", since)
        .order("reserved_at", { ascending: true })
        .limit(100),
      supabase
        .from("orders")
        .select("*")
        .eq("restaurant_id", tenantId)
        .neq("status", "paid")
        .neq("status", "cancelled")
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("payments")
        .select("*")
        .eq("restaurant_id", tenantId)
        .eq("status", "completed")
        .order("created_at", { ascending: false })
        .limit(500),
    ]);

  // Supabase reports query failures as `{ data: null, error }`. Without these
  // checks a partial outage would look like an empty floor and let the editor
  // save over real data. Fail closed so the page can render its load error.
  const queryErrors = [
    planResult.error,
    sectionsResult.error,
    tablesResult.error,
    sessionsResult.error,
    reservationsResult.error,
    ordersResult.error,
    paymentsResult.error,
  ].filter((error): error is NonNullable<typeof error> => Boolean(error));
  if (queryErrors.length > 0) {
    throw new Error(queryErrors.map((error) => error.message).join("; "));
  }

  const ready = true;
  const plan = (planResult.data ?? null) as FloorPlanRow | null;
  const sections = (sectionsResult.data ?? []) as FloorSectionRow[];
  const tables = ((tablesResult.data ?? []) as DiningTableRow[]).map(normalizeTable);
  const sessions = (sessionsResult.data ?? []) as TableSessionRow[];
  const reservations = (reservationsResult.data ?? []) as ReservationRow[];
  const orders = (ordersResult.data ?? []) as OrderRow[];
  const payments = (paymentsResult.data ?? []) as PaymentRow[];

  return {
    ready,
    plan,
    sections,
    tables,
    sessions,
    reservations,
    // Keep table-assigned orders whose session is still null. They can be
    // adopted when the table is seated and remain recoverable via the Floor
    // "link order" control.
    orders,
    payments: payments.filter(
      (payment) => Boolean(payment.table_session_id),
    ),
  };
}

export async function saveFloorPlan(
  tenantId: string,
  planInput: {
    name: string;
    width: number;
    height: number;
    gridSize: number;
  },
  sections: readonly SectionWrite[],
  placements: readonly TablePlacementWrite[],
  tableIds: readonly string[],
): Promise<void> {
  const supabase = await createClient();
  const now = new Date().toISOString();

  const { data: existingPlan, error: planLookupError } = await supabase
    .from("floor_plans")
    .select("id")
    .eq("restaurant_id", tenantId)
    .maybeSingle();
  if (planLookupError) {
    throw new Error(planLookupError.message);
  }

  let planId = existingPlan?.id;
  if (planId) {
    const { error } = await supabase
      .from("floor_plans")
      .update({
        name: planInput.name,
        width: planInput.width,
        height: planInput.height,
        grid_size: planInput.gridSize,
        is_active: true,
        updated_at: now,
      })
      .eq("id", planId)
      .eq("restaurant_id", tenantId);
    if (error) {
      throw new Error(error.message);
    }
  } else {
    const { data, error } = await supabase
      .from("floor_plans")
      .insert({
        restaurant_id: tenantId,
        name: planInput.name,
        width: planInput.width,
        height: planInput.height,
        grid_size: planInput.gridSize,
        is_active: true,
      })
      .select("id")
      .single();
    if (error) {
      throw new Error(error.message);
    }
    planId = data.id;
  }

  const { data: existingSections, error: sectionsReadError } = await supabase
    .from("floor_sections")
    .select("id, sort_order")
    .eq("restaurant_id", tenantId)
    .order("sort_order", { ascending: true });
  if (sectionsReadError) {
    throw new Error(sectionsReadError.message);
  }

  const { data: currentTables, error: currentTablesError } = await supabase
    .from("dining_tables")
    .select("id, status, is_active, section_id")
    .eq("restaurant_id", tenantId);
  if (currentTablesError) {
    throw new Error(currentTablesError.message);
  }
  const currentByTableId = new Map(
    (currentTables ?? []).map((table) => [
      table.id as string,
      table as {
        id: string;
        status: DiningTableRow["status"];
        is_active: boolean;
        section_id: string | null;
      },
    ]),
  );

  // Upsert replacements before removing anything. A failed write must leave
  // the previous layout and its table assignments in place.
  const { rows: sectionRows, obsoleteIds } = reconcileFloorSections(
    existingSections ?? [],
    sections,
    {
      restaurantId: tenantId,
      floorPlanId: planId,
      newId: randomUUID,
    },
  );
  if (sectionRows.length > 0) {
    const { error: upsertSectionsError } = await supabase
      .from("floor_sections")
      .upsert(sectionRows, { onConflict: "id" });
    if (upsertSectionsError) {
      throw new Error(upsertSectionsError.message);
    }
  }

  const allowed = new Set(tableIds);
  for (const placement of placements) {
    if (!allowed.has(placement.id)) {
      throw new Error("Table does not belong to the restaurant");
    }
    const sectionId =
      placement.sectionIndex === null
        ? null
        : sectionRows[placement.sectionIndex]?.id ?? null;
    // `inactive` is sticky in the SQL reconciler. Clearing it here lets a
    // re-activated table return to service without dropping a live occupied
    // or reserved status.
    const current = currentByTableId.get(placement.id);
    const status = placement.isActive
      ? current?.status === "inactive"
        ? "available"
        : current?.status
      : "inactive";
    const { error } = await supabase
      .from("dining_tables")
      .update({
        floor_plan_id: planId,
        section_id: sectionId,
        label: placement.label,
        seats: placement.seats,
        x: placement.x,
        y: placement.y,
        width: placement.width,
        height: placement.height,
        shape: placement.shape,
        rotation: placement.rotation,
        is_active: placement.isActive,
        ...(status ? { status } : {}),
        updated_at: now,
      })
      .eq("id", placement.id)
      .eq("restaurant_id", tenantId);
    if (error) {
      throw new Error(error.message);
    }
  }

  // Only unused old sections can be removed safely; a table missing from the
  // payload still points at its old section and must keep that grouping.
  const placedTableIds = new Set(placements.map((placement) => placement.id));
  const referencedObsoleteIds = new Set<string>();
  for (const table of currentByTableId.values()) {
    if (
      placedTableIds.has(table.id) ||
      !table.section_id ||
      !obsoleteIds.includes(table.section_id)
    ) {
      continue;
    }
    referencedObsoleteIds.add(table.section_id);
  }
  const deletableIds = obsoleteIds.filter(
    (id) => !referencedObsoleteIds.has(id),
  );
  if (deletableIds.length > 0) {
    const { error: deleteSectionsError } = await supabase
      .from("floor_sections")
      .delete()
      .eq("restaurant_id", tenantId)
      .in("id", deletableIds);
    if (deleteSectionsError) {
      throw new Error(deleteSectionsError.message);
    }
  }
}

export async function createFloorTable(
  tenantId: string,
  input: { label: string; seats: number; qrToken: string; shape: "round" | "rectangle" },
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("dining_tables").insert({
    restaurant_id: tenantId,
    label: input.label,
    seats: input.seats,
    status: "available",
    qr_token: input.qrToken,
    shape: input.shape,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function archiveFloorTable(
  tenantId: string,
  id: string,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("dining_tables")
    .update({ status: "inactive", is_active: false })
    .eq("id", id)
    .eq("restaurant_id", tenantId);
  if (error) {
    throw new Error(error.message);
  }
}

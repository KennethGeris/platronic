"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession, type ActiveSession } from "@/lib/auth/dal";
import { redactFloorSnapshotAmounts } from "@/lib/auth/redact-money";
import { canEditFloorPlan, canViewBillTotals } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { qrTokenSchema } from "@/lib/tables/schemas";
import { listTables } from "@/lib/tables/repository";
import {
  clampPlacement,
  floorPlanSchema,
  tablePlacementSchema,
  TABLE_SHAPES,
} from "@/lib/floor-plans/geometry";
import { archiveFloorTable, createFloorTable, getFloorSnapshot, saveFloorPlan } from "@/lib/floor-plans/repository";
import type { FloorPlanFormState } from "@/lib/floor-plans/types";

const sectionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Section colour must be a hex value"),
  sortOrder: z.coerce.number().int().min(0).max(100),
});

async function requirePlanEditor(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "floorPlan") ||
    !canEditFloorPlan(session.role)
  ) {
    return null;
  }
  return session;
}

function parseJson(value: FormDataEntryValue | null): unknown {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function newQrToken(): string {
  return qrTokenSchema.parse(randomBytes(12).toString("hex"));
}

function revalidateFloorPaths(): void {
  revalidatePath("/floor-plan");
  revalidatePath("/floor");
  revalidatePath("/tables");
  revalidatePath("/kitchen");
  revalidatePath("/orders");
  revalidatePath("/reservations");
  revalidatePath("/reports");
  revalidatePath("/r/[slug]/[table]", "page");
}

export async function saveFloorPlanAction(
  _previous: FloorPlanFormState,
  formData: FormData,
): Promise<FloorPlanFormState> {
  const session = await requirePlanEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const plan = floorPlanSchema.safeParse(parseJson(formData.get("plan")));
  const sections = z.array(sectionSchema).max(20).safeParse(parseJson(formData.get("sections")));
  const placements = z
    .array(tablePlacementSchema)
    .max(500)
    .safeParse(parseJson(formData.get("tables")));
  if (!plan.success || !sections.success || !placements.success) {
    return { error: "invalidInput" };
  }

  try {
    const tables = await listTables(session.restaurant.id);
    const allowed = new Map(tables.map((table) => [table.id, table]));
    if (placements.data.some((placement) => !allowed.has(placement.id))) {
      return { error: "invalidInput" };
    }
    if (
      placements.data.some(
        (placement) =>
          placement.sectionIndex !== null &&
          placement.sectionIndex >= sections.data.length,
      )
    ) {
      return { error: "invalidInput" };
    }

    const normalized = placements.data.map((placement) => {
      const table = allowed.get(placement.id)!;
      return {
        ...clampPlacement(
          {
            id: table.id,
            label: placement.label,
            seats: placement.seats,
            x: placement.x,
            y: placement.y,
            width: placement.width,
            height: placement.height,
            shape: placement.shape,
            rotation: placement.rotation,
            isActive: placement.isActive,
          },
          plan.data.width,
          plan.data.height,
          plan.data.gridSize,
        ),
        sectionIndex: placement.sectionIndex,
      };
    });

    await saveFloorPlan(
      session.restaurant.id,
      {
        name: plan.data.name,
        width: plan.data.width,
        height: plan.data.height,
        gridSize: plan.data.gridSize,
      },
      sections.data.map((section, index) => ({
        name: section.name,
        color: section.color,
        sortOrder: section.sortOrder ?? index,
      })),
      normalized,
      [...allowed.keys()],
    );
    revalidateFloorPaths();
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function createFloorTableAction(
  _previous: FloorPlanFormState,
  formData: FormData,
): Promise<FloorPlanFormState> {
  const session = await requirePlanEditor();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = z
    .object({
      label: z.string().trim().min(1).max(80),
      seats: z.coerce.number().int().min(1).max(200),
      shape: z.enum(TABLE_SHAPES).default("round"),
    })
    .safeParse({
      label: formData.get("label"),
      seats: formData.get("seats") ?? 2,
      shape: formData.get("shape") ?? "round",
    });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await createFloorTable(session.restaurant.id, {
      label: parsed.data.label,
      seats: parsed.data.seats,
      qrToken: newQrToken(),
      shape: parsed.data.shape,
    });
    revalidateFloorPaths();
    revalidatePath("/quick-start");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function archiveFloorTableAction(formData: FormData): Promise<void> {
  const session = await requirePlanEditor();
  if (!session) {
    return;
  }
  const id = z.string().uuid().safeParse(formData.get("id"));
  if (!id.success) {
    return;
  }
  try {
    await archiveFloorTable(session.restaurant.id, id.data);
    revalidateFloorPaths();
  } catch {
    // The unchanged row is shown on reload; RLS is the backstop.
  }
}

/** Server-authoritative refresh used by realtime and polling clients. */
export async function fetchFloorSnapshotAction() {
  const session = await requireSession();
  if (!canAccessModule(session.role, "floor")) {
    throw new Error("forbidden");
  }
  const snapshot = await getFloorSnapshot(session.restaurant.id);
  return canViewBillTotals(session.role)
    ? snapshot
    : redactFloorSnapshotAmounts(snapshot);
}

"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireSession, type ActiveSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  insertTable,
  setTableQrToken,
  setTableStatus,
  tableBelongsToTenant,
  updateTable,
} from "@/lib/tables/repository";
import {
  qrTokenSchema,
  tableIdSchema,
  tableSchema,
  tableStatusInputSchema,
} from "@/lib/tables/schemas";
import type { TableFormState } from "@/lib/tables/types";

async function requireTableManager(): Promise<ActiveSession | null> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "tables") ||
    !canManageRestaurant(session.role)
  ) {
    return null;
  }
  return session;
}

function newQrToken(): string {
  return qrTokenSchema.parse(randomBytes(12).toString("hex"));
}

function revalidateTablePaths(): void {
  revalidatePath("/tables");
  revalidatePath("/floor-plan");
  revalidatePath("/floor");
  revalidatePath("/kitchen");
  revalidatePath("/orders");
  revalidatePath("/reservations");
  revalidatePath("/reports");
  revalidatePath("/r/[slug]/[table]", "page");
  revalidatePath("/r/[slug]/book", "page");
}

function formValues(formData: FormData) {
  return {
    label: formData.get("label"),
    seats: formData.get("seats") ?? 0,
    status: formData.get("status") ?? "available",
  };
}

export async function createTableAction(
  _previous: TableFormState,
  formData: FormData,
): Promise<TableFormState> {
  const session = await requireTableManager();
  if (!session) {
    return { error: "forbidden" };
  }

  const parsed = tableSchema.safeParse(formValues(formData));
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  try {
    await insertTable(session.restaurant.id, {
      ...parsed.data,
      qrToken: newQrToken(),
    });
    revalidateTablePaths();
    revalidatePath("/quick-start");
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function updateTableAction(
  _previous: TableFormState,
  formData: FormData,
): Promise<TableFormState> {
  const session = await requireTableManager();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = tableIdSchema.safeParse(formData.get("id"));
  const parsed = tableSchema.safeParse(formValues(formData));
  if (!idResult.success || !parsed.success) {
    return { error: "invalidInput" };
  }
  if (!(await tableBelongsToTenant(session.restaurant.id, idResult.data))) {
    return { error: "invalidTable" };
  }

  try {
    await updateTable(session.restaurant.id, idResult.data, parsed.data);
    revalidateTablePaths();
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

export async function setTableStatusAction(formData: FormData): Promise<void> {
  const session = await requireTableManager();
  if (!session) {
    return;
  }

  const parsed = tableStatusInputSchema.safeParse({
    id: formData.get("id"),
    status: formData.get("status"),
  });
  if (!parsed.success) {
    return;
  }
  if (!(await tableBelongsToTenant(session.restaurant.id, parsed.data.id))) {
    return;
  }

  try {
    await setTableStatus(session.restaurant.id, parsed.data.id, parsed.data.status);
    revalidateTablePaths();
  } catch {
    // The unchanged row is shown on reload; RLS also blocks the write.
  }
}

export async function regenerateQrTokenAction(
  _previous: TableFormState,
  formData: FormData,
): Promise<TableFormState> {
  const session = await requireTableManager();
  if (!session) {
    return { error: "forbidden" };
  }

  const idResult = tableIdSchema.safeParse(formData.get("id"));
  if (!idResult.success) {
    return { error: "invalidInput" };
  }
  if (!(await tableBelongsToTenant(session.restaurant.id, idResult.data))) {
    return { error: "invalidTable" };
  }

  try {
    await setTableQrToken(
      session.restaurant.id,
      idResult.data,
      newQrToken(),
    );
    revalidateTablePaths();
    return { success: true };
  } catch {
    return { error: "generic" };
  }
}

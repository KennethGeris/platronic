import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

export type OrderTableEligibility = "ok" | "invalidTable" | "tableNotOccupied";

type DatabaseError = {
  code?: string;
  message?: string;
} | null;

/**
 * Dine-in and QR tickets belong to a table. Takeout tickets are table-less;
 * any table ID sent by an older or offline client is discarded before the
 * fingerprint is calculated.
 */
export function orderTableId(
  orderType: "dine_in" | "takeout" | "qr",
  submittedTableId: string | null,
): string | null {
  return orderType === "takeout" ? null : submittedTableId;
}

/**
 * The table's live status is re-read from the tenant-scoped row. This is the
 * application-level half of the invariant; migration 0019 adds the database
 * trigger that closes the check/insert race.
 */
export async function checkOrderTableEligibility(
  admin: AdminClient,
  restaurantId: string,
  tableId: string,
): Promise<OrderTableEligibility> {
  const { data, error } = await admin
    .from("dining_tables")
    .select("id,status")
    .eq("id", tableId)
    .eq("restaurant_id", restaurantId)
    .maybeSingle();

  if (error || !data) {
    return "invalidTable";
  }
  return data.status === "occupied" ? "ok" : "tableNotOccupied";
}

/** Maps the migration 0019 guard back to the client-facing error code. */
export function isOrderTableGuardError(error: DatabaseError): boolean {
  return (
    error?.code === "23514" &&
    /dine[-_]in[_ ]orders?[_ ]require|occupied[_ -]table|takeout[_ ]orders?[_ ]must[_ ]not/i.test(
      error.message ?? "",
    )
  );
}

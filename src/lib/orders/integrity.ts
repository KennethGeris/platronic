import "server-only";

import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

type RowQuery = {
  select(columns: string): {
    eq(column: string, value: string): Promise<{
      data: unknown[] | null;
      error: { message: string } | null;
    }>;
  };
};

/**
 * `order_item_modifiers` is not in the generated Database type yet, so this
 * narrow view is used instead of editing generated code.
 */
type IntegrityAdmin = {
  from(table: "order_items" | "order_item_modifiers"): RowQuery;
};

/**
 * A duplicate order id is only authoritative when its item and modifier rows
 * were written too. Without this check, a partially written order can be
 * replayed as a successful ticket with no items.
 *
 * The modifier count is a minimum: default-on choices removed by the guest are
 * resolved server-side and are not present in the submitted ID list.
 */
export async function isOrderComplete(
  admin: AdminClient,
  orderId: string,
  expectedItemCount: number,
  minimumModifierCount: number,
): Promise<boolean> {
  const client = admin as unknown as IntegrityAdmin;
  const [items, modifiers] = await Promise.all([
    client.from("order_items").select("id").eq("order_id", orderId),
    client
      .from("order_item_modifiers")
      .select("id")
      .eq("order_id", orderId),
  ]);

  if (items.error || modifiers.error || !items.data || !modifiers.data) {
    return false;
  }
  return (
    items.data.length === expectedItemCount &&
    modifiers.data.length >= minimumModifierCount
  );
}

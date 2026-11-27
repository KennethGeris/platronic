"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/dal";
import { canAccessModule } from "@/lib/modules/access";
import { getPosAdapterMode, isPosExportUrlConfigured } from "@/lib/pos/adapter";
import { createClient } from "@/lib/supabase/server";
import { isStripeConfigured } from "./stripe";
import { paymentSettingsSchema } from "./schemas";

export type PaymentSettingsFormState = {
  error?: "invalidInput" | "forbidden" | "generic";
  success?: boolean;
};

/**
 * Owners choose which methods and POS mode are active for their restaurant.
 * Secret values are never accepted from the browser; an integration can only
 * be enabled when its server environment is configured.
 */
export async function updatePaymentSettingsAction(
  _previous: PaymentSettingsFormState,
  formData: FormData,
): Promise<PaymentSettingsFormState> {
  const session = await requireSession();
  if (session.role !== "owner" || !canAccessModule(session.role, "settings")) {
    return { error: "forbidden" };
  }

  const parsed = paymentSettingsSchema.safeParse({
    paymentMethods: formData.getAll("paymentMethods"),
    posMode: formData.get("posMode"),
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
  }

  if (parsed.data.paymentMethods.includes("card") && !isStripeConfigured()) {
    return { error: "invalidInput" };
  }
  if (
    parsed.data.posMode === "export" &&
    (getPosAdapterMode() !== "export" || !isPosExportUrlConfigured())
  ) {
    return { error: "invalidInput" };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("restaurants")
    .update({
      payment_methods_enabled: parsed.data.paymentMethods,
      pos_mode: parsed.data.posMode,
      updated_at: new Date().toISOString(),
    })
    .eq("id", session.restaurant.id);

  if (error) {
    return { error: "generic" };
  }

  revalidatePath("/settings");
  revalidatePath("/dashboard");
  return { success: true };
}

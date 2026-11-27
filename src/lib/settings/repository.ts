import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { RestaurantSettingsInput } from "./schemas";

/**
 * The restaurant id is taken from the active session, never from the form.
 * RLS also requires an owner or manager membership for the update.
 */
export async function updateRestaurantSettings(
  tenantId: string,
  input: RestaurantSettingsInput,
): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("restaurants")
    .update({
      name: input.name,
      slug: input.slug,
      timezone: input.timezone,
      default_locale: input.defaultLocale,
      address: input.address || null,
      phone: input.phone || null,
      is_published: input.isPublished,
      currency: input.currency,
      default_tax_rate_bps: input.defaultTaxRateBps,
      updated_at: new Date().toISOString(),
    })
    .eq("id", tenantId);

  if (error) {
    throw error;
  }
}

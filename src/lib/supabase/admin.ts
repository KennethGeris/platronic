import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import { getSupabasePublicEnv } from "@/lib/env";
import { serverRealtimeTransport } from "@/lib/supabase/transport";

/**
 * Service-role client. Bypasses row-level security, so it must only be used in
 * server-side onboarding and controlled public flows. Never import this module
 * from a Client Component.
 */
export function createAdminClient() {
  const { url } = getSupabasePublicEnv();
  // Supabase now calls this the "secret" key; older projects call it the
  // service role key. Either name works, but never expose the value to clients.
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY ?? "";

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Supabase admin access is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).",
    );
  }

  return createSupabaseClient<Database>(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    realtime: { transport: serverRealtimeTransport },
  });
}

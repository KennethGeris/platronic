import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/database";
import { requireSupabasePublicEnv } from "@/lib/env";
import { serverRealtimeTransport } from "@/lib/supabase/transport";

/**
 * Request-scoped Supabase client for Server Components, Server Actions, and
 * Route Handlers. Cookie writes fail in Server Components, so they are ignored
 * there; the proxy refreshes the session instead.
 */
export async function createClient() {
  const { url, anonKey } = requireSupabasePublicEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, anonKey, {
    realtime: { transport: serverRealtimeTransport },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component; the proxy handles refresh.
        }
      },
    },
  });
}

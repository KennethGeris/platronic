"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types/database";
import { requireSupabasePublicEnv } from "@/lib/env";

let client: ReturnType<typeof createBrowserClient<Database>> | undefined;

/** Singleton browser client. Safe to call from any client component. */
export function createClient() {
  if (!client) {
    const { url, anonKey } = requireSupabasePublicEnv();
    client = createBrowserClient<Database>(url, anonKey);
  }
  return client;
}

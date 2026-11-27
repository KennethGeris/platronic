/**
 * Public Supabase configuration. These values are safe to expose to the
 * browser; row-level security protects tenant data.
 *
 * Returning `configured: false` instead of throwing lets the UI render a setup
 * checklist before a Supabase project exists.
 */
export function getSupabasePublicEnv() {
  // Supabase CLI-style names (SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY) are
  // accepted as fallbacks; NEXT_PUBLIC_ aliases are still required for the
  // browser bundle. See .env.example and docs/setup.md.
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  // Supabase now issues "publishable" keys; older projects use "anon" keys.
  // Accept either so local setup works with both naming conventions.
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    "";

  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
  };
}

export function requireSupabasePublicEnv() {
  const env = getSupabasePublicEnv();
  if (!env.configured) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) in .env.local.",
    );
  }
  return env;
}

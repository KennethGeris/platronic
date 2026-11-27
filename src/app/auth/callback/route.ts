import { NextResponse } from "next/server";
import { resolveAppOrigin } from "@/lib/app-url";
import { safeNextPath } from "@/lib/auth/redirect";
import { createClient } from "@/lib/supabase/server";

/**
 * Handles Supabase auth redirects (email confirmation, magic links, OAuth).
 * The app's main email/password flow signs in directly, but this keeps the
 * standard Supabase flow working.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const origin = resolveAppOrigin({
    configured: process.env.NEXT_PUBLIC_APP_URL,
    requestOrigin: new URL(request.url).origin,
    requireConfigured: process.env.NODE_ENV === "production",
  });
  if (!origin) {
    return NextResponse.redirect(new URL("/login?error=config", request.url));
  }

  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"), origin);

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        return NextResponse.redirect(new URL(next, origin));
      }
    } catch {
      // Fall through to the login redirect.
    }
  }

  return NextResponse.redirect(new URL("/login?error=auth", origin));
}

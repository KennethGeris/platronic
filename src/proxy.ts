import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicEnv } from "@/lib/env";
import {
  getPortalHost,
  isPortalHost,
  isPublicPortalPath,
} from "@/lib/portal";
import type { Database } from "@/types/database";

/**
 * Refreshes the Supabase auth session on every request so server renders and
 * Server Actions see a valid user. Authorization itself is enforced in the
 * data access layer and RLS, not here.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({
    request: { headers: request.headers },
  });

  // Next.js inlines NEXT_PUBLIC_* values at build time, so they are reliable
  // inside Proxy. The portal hostname is not a secret; it only selects which
  // host serves staff routes.
  const portalHost = getPortalHost({
    url: process.env.NEXT_PUBLIC_PORTAL_URL ?? process.env.PORTAL_URL,
    host: process.env.NEXT_PUBLIC_PORTAL_HOST ?? process.env.PORTAL_HOST,
  });
  if (portalHost) {
    const requestHost =
      request.headers.get("host") ??
      request.headers.get("x-forwarded-host") ??
      request.nextUrl.hostname;
    const onPortalHost = isPortalHost({
      hostname: requestHost,
      portalHost,
    });

    if (onPortalHost && request.nextUrl.pathname === "/") {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      return NextResponse.redirect(url);
    }

    if (!onPortalHost && !isPublicPortalPath(request.nextUrl.pathname)) {
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  const { url, anonKey, configured } = getSupabasePublicEnv();
  if (!configured) {
    return response;
  }

  const supabase = createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });

        response = NextResponse.next({
          request: { headers: request.headers },
        });

        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Touching getUser() is what triggers a refresh when needed.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icons/|sw.js|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

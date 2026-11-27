import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getPortalOriginFromHeaders } from "@/lib/app-url";
import { safeNextPath } from "@/lib/auth/redirect";
import { setActiveRestaurantCookie } from "@/lib/auth/tenant-cookies";
import { createRestaurantForOwner } from "@/lib/auth/restaurant";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

function pendingValue(
  metadata: Record<string, unknown> | undefined,
  key: string,
): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/**
 * Handles Supabase auth redirects (email confirmation, magic links, OAuth).
 * The app's main email/password flow signs in directly, but this keeps the
 * standard Supabase flow working — including restaurant creation after email
 * confirmation, which would otherwise lose the pending signup details.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  let origin: string;
  try {
    origin = await getPortalOriginFromHeaders();
  } catch {
    return NextResponse.redirect(new URL("/login?error=config", request.url));
  }

  const code = searchParams.get("code");
  const next = safeNextPath(searchParams.get("next"), origin);

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          const metadata = user.user_metadata as Record<string, unknown>;
          const pendingName = pendingValue(metadata, "pending_restaurant_name");
          const pendingSlug = pendingValue(metadata, "pending_restaurant_slug");

          if (pendingName && pendingSlug) {
            const { data: existingMemberships } = await supabase
              .from("memberships")
              .select("id")
              .eq("user_id", user.id)
              .limit(1);

            if (!existingMemberships?.length) {
              try {
                const admin = createAdminClient();
                const restaurant = await createRestaurantForOwner(
                  admin,
                  user.id,
                  {
                    name: pendingName,
                    slug: pendingSlug,
                    ownerName: pendingValue(metadata, "full_name") ?? "Owner",
                  },
                );
                await admin.auth.admin.updateUserById(user.id, {
                  user_metadata: {
                    ...metadata,
                    pending_restaurant_name: null,
                    pending_restaurant_slug: null,
                  },
                });
                await setActiveRestaurantCookie(restaurant.id);
                revalidatePath("/", "layout");
                return NextResponse.redirect(new URL("/quick-start", origin));
              } catch {
                return NextResponse.redirect(new URL("/onboarding", origin));
              }
            }
          }
        }

        return NextResponse.redirect(new URL(next, origin));
      }
    } catch {
      // Fall through to the login redirect.
    }
  }

  return NextResponse.redirect(new URL("/login?error=auth", origin));
}

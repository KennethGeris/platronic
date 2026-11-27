"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAppOriginFromHeaders } from "@/lib/app-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createRestaurantForOwner } from "./restaurant";
import {
  createRestaurantSchema,
  signInSchema,
  signUpSchema,
} from "./schemas";
import { getCurrentUser, getActiveSession, getMemberships } from "./dal";
import { landingPathForRole } from "./roles";
import { clearActiveRestaurantCookie, setActiveRestaurantCookie } from "./tenant-cookies";
import { isValidRestaurantId } from "./tenant";

export type AuthFormState = {
  error?: "invalidCredentials" | "emailTaken" | "genericError";
  fieldErrors?: Record<string, string[]>;
  checkEmail?: boolean;
};

function mapAuthError(message: string): AuthFormState["error"] {
  const normalized = message.toLowerCase();
  if (
    normalized.includes("already") ||
    normalized.includes("registered") ||
    normalized.includes("exists")
  ) {
    return "emailTaken";
  }
  if (
    normalized.includes("invalid") ||
    normalized.includes("credentials") ||
    normalized.includes("password")
  ) {
    return "invalidCredentials";
  }
  return "genericError";
}

export async function signInAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error) {
      return { error: mapAuthError(error.message) };
    }
  } catch {
    return { error: "genericError" };
  }

  await clearActiveRestaurantCookie();

  // When email confirmation is enabled the restaurant is created after the
  // user actually confirms and signs in, using the pending values stored at
  // signup. This keeps owner signup usable without auto-confirming addresses.
  const user = await getCurrentUser();
  const metadata = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const pendingName =
    typeof metadata.pending_restaurant_name === "string"
      ? metadata.pending_restaurant_name
      : "";
  const pendingSlug =
    typeof metadata.pending_restaurant_slug === "string"
      ? metadata.pending_restaurant_slug
      : "";
  const memberships = user ? await getMemberships() : [];

  if (user && pendingName && pendingSlug && memberships.length === 0) {
    try {
      const admin = createAdminClient();
      const restaurant = await createRestaurantForOwner(admin, user.id, {
        name: pendingName,
        slug: pendingSlug,
        ownerName:
          typeof metadata.full_name === "string" ? metadata.full_name : "Owner",
      });
      await admin.auth.admin.updateUserById(user.id, {
        user_metadata: {
          ...metadata,
          full_name: metadata.full_name,
          pending_restaurant_name: null,
          pending_restaurant_slug: null,
        },
      });
      await setActiveRestaurantCookie(restaurant.id);
    } catch {
      redirect("/onboarding");
    }
  }

  const activeSession = await getActiveSession();
  redirect(activeSession ? landingPathForRole(activeSession.role) : "/onboarding");
}

export async function signUpAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const parsed = signUpSchema.safeParse({
    restaurantName: formData.get("restaurantName"),
    slug: formData.get("slug") || "",
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const { restaurantName, slug, fullName, email, password } = parsed.data;

  let supabase;
  let admin;
  let appOrigin;
  try {
    supabase = await createClient();
    admin = createAdminClient();
    appOrigin = await getAppOriginFromHeaders();
  } catch {
    return { error: "genericError" };
  }

  // Never auto-confirm a public signup: proving control of the address is what
  // keeps an invite bound to its intended email. If a project disables email
  // confirmation, Supabase returns a session and the flow continues inline.
  const { data: created, error: createError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${appOrigin}/auth/callback`,
      data: {
        full_name: fullName,
        pending_restaurant_name: restaurantName,
        pending_restaurant_slug: slug,
      },
    },
  });

  if (createError) {
    return { error: mapAuthError(createError.message) };
  }
  const userId = created.user?.id;
  if (!userId) {
    return { error: "genericError" };
  }

  if (!created.session) {
    return { checkEmail: true };
  }

  try {
    const restaurant = await createRestaurantForOwner(admin, userId, {
      name: restaurantName,
      slug,
      ownerName: fullName,
    });
    await admin.auth.admin.updateUserById(userId, {
      user_metadata: {
        full_name: fullName,
        pending_restaurant_name: null,
        pending_restaurant_slug: null,
      },
    });
    await setActiveRestaurantCookie(restaurant.id);
  } catch {
    // The account exists but the restaurant did not. Onboarding can finish it.
    redirect("/onboarding");
  }

  redirect("/dashboard");
}

export async function createRestaurantAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const parsed = createRestaurantSchema.safeParse({
    restaurantName: formData.get("restaurantName"),
    slug: formData.get("slug") || "",
  });

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  try {
    const admin = createAdminClient();
    const restaurant = await createRestaurantForOwner(admin, user.id, {
      name: parsed.data.restaurantName,
      slug: parsed.data.slug,
    });
    await setActiveRestaurantCookie(restaurant.id);
  } catch {
    return { error: "genericError" };
  }

  revalidatePath("/", "layout");
  redirect("/dashboard");
}

/**
 * Switch the active tenant. The client only sends a restaurant id; membership
 * is re-checked from the session so a crafted POST cannot select another
 * restaurant's data.
 */
export async function switchRestaurantAction(
  formData: FormData,
): Promise<void> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const raw = formData.get("restaurantId");
  const requestedId = typeof raw === "string" ? raw : null;
  if (!isValidRestaurantId(requestedId)) {
    return;
  }

  const memberships = await getMemberships();
  const allowed = memberships.some(
    (membership) =>
      membership.restaurant_id === requestedId &&
      membership.is_active &&
      membership.restaurants !== null,
  );
  if (!allowed) {
    return;
  }

  await setActiveRestaurantCookie(requestedId);
  revalidatePath("/", "layout");
}

export async function signOutAction(): Promise<void> {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    // Ignore: the user should still land on a safe page.
  }

  await clearActiveRestaurantCookie();
  redirect("/");
}

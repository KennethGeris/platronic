"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getPortalOriginFromHeaders } from "@/lib/app-url";
import { getInviteDetails } from "@/lib/staff/repository";
import { normalizeEmail } from "@/lib/staff/schemas";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { mapAuthError, type AuthFormError } from "./errors";
import { inviteTokenFromPath, safeAuthRedirectPath } from "./redirect";
import { createRestaurantForOwner } from "./restaurant";
import {
  createRestaurantSchema,
  invitedSignUpSchema,
  signInSchema,
  signUpSchema,
} from "./schemas";
import { getCurrentUser, getActiveSession, getMemberships } from "./dal";
import { landingPathForRole } from "./roles";
import { clearActiveRestaurantCookie, setActiveRestaurantCookie } from "./tenant-cookies";
import { isValidRestaurantId } from "./tenant";

export type AuthFormState = {
  error?: AuthFormError;
  fieldErrors?: Record<string, string[]>;
  checkEmail?: boolean;
};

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

  const rawNext = formData.get("next");
  const next = safeAuthRedirectPath(typeof rawNext === "string" ? rawNext : null);
  const inviteToken = inviteTokenFromPath(next);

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
  let createdFromPendingRestaurant = false;

  // An invite recipient is joining an existing restaurant. Never create an
  // owner tenant for them, even if they once started an owner signup.
  if (!inviteToken && user && pendingName && pendingSlug && memberships.length === 0) {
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
      createdFromPendingRestaurant = true;
    } catch {
      redirect("/onboarding");
    }
  }

  const activeSession = await getActiveSession();
  if (createdFromPendingRestaurant) {
    redirect("/quick-start");
  }
  redirect(
    next !== "/dashboard"
      ? next
      : activeSession
        ? landingPathForRole(activeSession.role)
        : "/onboarding",
  );
}

export async function signUpAction(
  _previousState: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const rawNext = formData.get("next");
  const next = safeAuthRedirectPath(typeof rawNext === "string" ? rawNext : null);
  const inviteToken = inviteTokenFromPath(next);
  const fields = {
    restaurantName: formData.get("restaurantName"),
    slug: formData.get("slug") || "",
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  };
  const parsed = inviteToken
    ? invitedSignUpSchema.safeParse(fields)
    : signUpSchema.safeParse(fields);

  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const signUpFields: {
    fullName: string;
    email: string;
    password: string;
    restaurantName?: string;
    slug?: string;
  } = parsed.data;
  const { fullName, email, password } = signUpFields;

  let inviteDetails: Awaited<ReturnType<typeof getInviteDetails>> = null;
  if (inviteToken) {
    try {
      inviteDetails = await getInviteDetails(inviteToken);
    } catch {
      return { error: "genericError" };
    }
    if (!inviteDetails || inviteDetails.status !== "pending") {
      return { error: "invalidInvite" };
    }
    if (
      normalizeEmail(email) !== normalizeEmail(inviteDetails.email)
    ) {
      return { error: "inviteEmailMismatch" };
    }
  }

  let supabase;
  let admin;
  try {
    supabase = await createClient();
    admin = createAdminClient();
  } catch {
    return { error: "genericError" };
  }

  // Staff invitations are bound to a high-entropy token, and the email was
  // checked against that invitation above. Creating the account directly avoids
  // a project-wide email rate limit blocking a new hire. The invite link itself
  // is the proof of authorization; no restaurant is created here.
  if (inviteToken) {
    const { error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (createError) {
      return { error: mapAuthError(createError.message) };
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) {
      return { error: mapAuthError(signInError.message) };
    }
    redirect(next);
  }

  let appOrigin;
  try {
    appOrigin = await getPortalOriginFromHeaders();
  } catch {
    return { error: "genericError" };
  }

  // Owner signup still proves control of the address. If a project disables
  // email confirmation, Supabase returns a session and the flow continues inline.
  const callbackUrl = new URL("/auth/callback", appOrigin);
  if (next !== "/dashboard") {
    callbackUrl.searchParams.set("next", next);
  }
  const { data: created, error: createError } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: callbackUrl.toString(),
      data: {
        full_name: fullName,
        pending_restaurant_name: signUpFields.restaurantName,
        pending_restaurant_slug: signUpFields.slug,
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

  if (!signUpFields.restaurantName) {
    return { error: "genericError" };
  }

  try {
    const restaurant = await createRestaurantForOwner(admin, userId, {
      name: signUpFields.restaurantName,
      slug: signUpFields.slug ?? "",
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

  redirect(next === "/dashboard" ? "/quick-start" : next);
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
  redirect("/quick-start");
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

async function signOutAndRedirect(path: string): Promise<never> {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
  } catch {
    // Ignore: the user should still land on a safe page.
  }

  await clearActiveRestaurantCookie();
  redirect(path);
}

export async function signOutAction(): Promise<void> {
  await signOutAndRedirect("/");
}

/**
 * Used when a signed-in user must switch accounts (for example, an invitation
 * belongs to a different email). Sanitize the return path so a crafted form
 * cannot turn sign-out into an open redirect or bounce back through /login.
 */
export async function signOutAndContinueAction(
  formData: FormData,
): Promise<void> {
  const rawNext = formData.get("next");
  const next = safeAuthRedirectPath(
    typeof rawNext === "string" ? rawNext : null,
  );
  await signOutAndRedirect(next);
}

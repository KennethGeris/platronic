"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createRestaurantForOwner } from "./restaurant";
import {
  createRestaurantSchema,
  signInSchema,
  signUpSchema,
} from "./schemas";
import { getCurrentUser, getMemberships } from "./dal";
import { clearActiveRestaurantCookie, setActiveRestaurantCookie } from "./tenant-cookies";
import { isValidRestaurantId } from "./tenant";

export type AuthFormState = {
  error?: "invalidCredentials" | "emailTaken" | "genericError";
  fieldErrors?: Record<string, string[]>;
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
  redirect("/dashboard");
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

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "genericError" };
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (createError || !created.user) {
    return {
      error: createError ? mapAuthError(createError.message) : "genericError",
    };
  }

  const userId = created.user.id;

  try {
    const supabase = await createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      await admin.auth.admin.deleteUser(userId);
      return { error: "genericError" };
    }
  } catch {
    await admin.auth.admin.deleteUser(userId);
    return { error: "genericError" };
  }

  try {
    const restaurant = await createRestaurantForOwner(admin, userId, {
      name: restaurantName,
      slug,
      ownerName: fullName,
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

"use server";

import { hasLocale } from "next-intl";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import {
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  routing,
} from "./routing";

export async function setLocale(locale: string) {
  if (!hasLocale(routing.locales, locale)) {
    return;
  }

  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE_NAME, locale, {
    path: "/",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    sameSite: "lax",
  });

  // Keep the preference on the user's profile when signed in. The cookie is
  // authoritative for anonymous surfaces such as the public QR menu.
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase.from("profiles").upsert(
        { id: user.id, locale },
        { onConflict: "id" },
      );
    }
  } catch {
    // A failed profile sync must never prevent the local locale change.
  }

  revalidatePath("/", "layout");
}

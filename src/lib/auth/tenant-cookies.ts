import "server-only";

import { cookies } from "next/headers";
import {
  ACTIVE_RESTAURANT_COOKIE,
  ACTIVE_RESTAURANT_MAX_AGE,
  isValidRestaurantId,
} from "./tenant";

/** Read the requested tenant. It is always validated against memberships. */
export async function getActiveRestaurantCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(ACTIVE_RESTAURANT_COOKIE)?.value ?? null;
  return isValidRestaurantId(value) ? value : null;
}

/** Call only after checking that the user has a membership for this tenant. */
export async function setActiveRestaurantCookie(
  restaurantId: string,
): Promise<void> {
  if (!isValidRestaurantId(restaurantId)) {
    return;
  }

  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_RESTAURANT_COOKIE, restaurantId, {
    path: "/",
    maxAge: ACTIVE_RESTAURANT_MAX_AGE,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}

export async function clearActiveRestaurantCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_RESTAURANT_COOKIE);
}

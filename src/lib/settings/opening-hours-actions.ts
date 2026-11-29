"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import {
  closureFormValues,
  closureInputSchema,
  weeklyHoursFormValues,
  weeklyHoursSchema,
  type ClosureFormValues,
} from "@/lib/hours/schemas";
import type { WeeklyHourInput } from "@/lib/hours/schedule";
import {
  addRestaurantClosure,
  removeRestaurantClosure,
  saveRestaurantOpeningHours,
} from "@/lib/settings/opening-hours-repository";

export type HoursFormState = {
  error?: "invalidInput" | "forbidden" | "duplicate" | "generic";
  success?: boolean;
  values?: WeeklyHourInput[];
  closureValues?: ClosureFormValues;
};

async function authorizedRestaurant() {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "settings") ||
    !canManageRestaurant(session.role)
  ) {
    return null;
  }
  return session.restaurant;
}

function revalidateGuestPages(slug: string) {
  revalidatePath("/settings");
  revalidatePath(`/r/${slug}`, "layout");
}

export async function updateOpeningHoursAction(
  _previous: HoursFormState,
  formData: FormData,
): Promise<HoursFormState> {
  const values = weeklyHoursFormValues(formData);
  const restaurant = await authorizedRestaurant();
  if (!restaurant) {
    return { error: "forbidden", values };
  }

  const parsed = weeklyHoursSchema.safeParse(values);
  if (!parsed.success) {
    return { error: "invalidInput", values };
  }

  try {
    await saveRestaurantOpeningHours(restaurant.id, parsed.data);
    revalidateGuestPages(restaurant.slug);
    return { success: true };
  } catch {
    return { error: "generic", values };
  }
}

export async function addRestaurantClosureAction(
  _previous: HoursFormState,
  formData: FormData,
): Promise<HoursFormState> {
  const closureValues = closureFormValues(formData);
  const restaurant = await authorizedRestaurant();
  if (!restaurant) {
    return { error: "forbidden", closureValues };
  }

  const parsed = closureInputSchema.safeParse(closureValues);
  if (!parsed.success) {
    return { error: "invalidInput", closureValues };
  }

  try {
    await addRestaurantClosure(restaurant.id, parsed.data);
    revalidateGuestPages(restaurant.slug);
    return { success: true };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? error.code
        : null;
    // The unique constraint guards legacy single days; the exclusion
    // constraint guards overlapping canonical ranges.
    if (code === "23505" || code === "23P01") {
      return { error: "duplicate", closureValues };
    }
    return { error: "generic", closureValues };
  }
}

export async function deleteRestaurantClosureAction(
  closureId: string,
): Promise<void> {
  const parsed = z.string().uuid().safeParse(closureId);
  if (!parsed.success) {
    return;
  }

  const restaurant = await authorizedRestaurant();
  if (!restaurant) {
    return;
  }

  try {
    await removeRestaurantClosure(restaurant.id, parsed.data);
    revalidateGuestPages(restaurant.slug);
  } catch {
    // A stale row or concurrent delete is harmless; the next render is fresh.
  }
}

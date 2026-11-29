"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { updateRestaurantSettings } from "@/lib/settings/repository";
import {
  settingsFormValues,
  settingsSchema,
  type SettingsFormValues,
} from "@/lib/settings/schemas";

export type SettingsFormState = {
  error?: "invalidInput" | "forbidden" | "slugTaken" | "generic";
  success?: boolean;
  values?: SettingsFormValues;
};

export async function updateRestaurantSettingsAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const values = settingsFormValues(formData);
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "settings") ||
    !canManageRestaurant(session.role)
  ) {
    return { error: "forbidden", values };
  }

  const parsed = settingsSchema.safeParse({
    name: values.name,
    slug: values.slug,
    timezone: values.timezone,
    defaultLocale: values.defaultLocale,
    address: values.address,
    phone: values.phone,
    isPublished: values.isPublished,
    currency: formData.get("currency") ?? "CAD",
    defaultTaxRateBps: values.defaultTaxRatePercent,
  });
  if (!parsed.success) {
    return { error: "invalidInput", values };
  }

  try {
    await updateRestaurantSettings(session.restaurant.id, parsed.data);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return { success: true };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "23505"
    ) {
      return { error: "slugTaken", values };
    }
    return { error: "generic", values };
  }
}

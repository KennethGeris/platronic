"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { updateRestaurantSettings } from "@/lib/settings/repository";
import { settingsSchema } from "@/lib/settings/schemas";

export type SettingsFormState = {
  error?: "invalidInput" | "forbidden" | "slugTaken" | "generic";
  success?: boolean;
};

export async function updateRestaurantSettingsAction(
  _previous: SettingsFormState,
  formData: FormData,
): Promise<SettingsFormState> {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "settings") ||
    !canManageRestaurant(session.role)
  ) {
    return { error: "forbidden" };
  }

  const parsed = settingsSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug"),
    timezone: formData.get("timezone"),
    defaultLocale: formData.get("defaultLocale"),
    address: formData.get("address") ?? "",
    phone: formData.get("phone") ?? "",
    isPublished: formData.get("isPublished") === "on",
    currency: formData.get("currency") ?? "CAD",
    defaultTaxRateBps: formData.get("defaultTaxRatePercent") ?? "5",
  });
  if (!parsed.success) {
    return { error: "invalidInput" };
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
      return { error: "slugTaken" };
    }
    return { error: "generic" };
  }
}

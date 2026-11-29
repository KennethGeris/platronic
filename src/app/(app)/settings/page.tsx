import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { SettingsForm } from "@/components/settings/settings-form";
import { OpeningHoursForm } from "@/components/settings/opening-hours-form";
import {
  getRestaurantClosures,
  getRestaurantOpeningHours,
} from "@/lib/settings/opening-hours-repository";
import type {
  RestaurantClosureRow,
  RestaurantOpeningHourRow,
} from "@/types/database";
import { PaymentPosStatusPanel } from "@/components/settings/payment-pos-status";
import { PaymentSettingsForm } from "@/components/settings/payment-settings-form";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { listPaymentProviders } from "@/lib/payments/provider";
import { isStripeConfigured } from "@/lib/payments/stripe";
import {
  getEffectivePosMode,
  isPosExportUrlConfigured,
} from "@/lib/pos/adapter";

export default async function SettingsPage() {
  const session = await requireSession();

  if (
    !canAccessModule(session.role, "settings") ||
    !canManageRestaurant(session.role)
  ) {
    notFound();
  }

  const t = await getTranslations("settingsAdmin");

  // Fall back to defaults if migration 0013 has not been applied yet; saving
  // still requires the tables, but the rest of settings stays usable.
  let weeklyHours: RestaurantOpeningHourRow[] = [];
  let closures: RestaurantClosureRow[] = [];
  try {
    [weeklyHours, closures] = await Promise.all([
      getRestaurantOpeningHours(session.restaurant.id),
      getRestaurantClosures(session.restaurant.id),
    ]);
  } catch (error) {
    // Only a genuinely missing migration should fall back to the default week.
    // A Supabase outage must not render defaults that staff can save over the
    // real hours.
    const code = (error as { code?: unknown } | null)?.code;
    const message =
      error instanceof Error
        ? error.message.toLowerCase()
        : String(error).toLowerCase();
    if (code !== "42P01" && !message.includes("does not exist")) {
      throw error;
    }
  }

  const paymentProviders = listPaymentProviders();
  const posMode = getEffectivePosMode(session.restaurant.pos_mode);
  const posExportConfigured = isPosExportUrlConfigured();

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      </header>
      {!session.restaurant.is_published ? (
        <Alert>{t("unpublishedNotice")}</Alert>
      ) : null}
      <SettingsForm restaurant={session.restaurant} />
      <OpeningHoursForm hours={weeklyHours} closures={closures} />
      <PaymentSettingsForm
        methods={session.restaurant.payment_methods_enabled ?? [
          "cash",
          "interac",
        ]}
        posMode={session.restaurant.pos_mode ?? "demo"}
        stripeConfigured={isStripeConfigured()}
        posExportConfigured={posExportConfigured}
        ownerOnly={session.role !== "owner"}
      />
      <PaymentPosStatusPanel
        providers={paymentProviders}
        posMode={posMode}
        posExportConfigured={posExportConfigured}
      />
    </div>
  );
}

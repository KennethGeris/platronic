import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { SettingsForm } from "@/components/settings/settings-form";
import { PaymentPosStatusPanel } from "@/components/settings/payment-pos-status";
import { PaymentSettingsForm } from "@/components/settings/payment-settings-form";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { listPaymentProviders } from "@/lib/payments/provider";
import { isStripeConfigured } from "@/lib/payments/stripe";
import {
  getPosAdapterMode,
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
  const paymentProviders = listPaymentProviders();
  const posMode = getPosAdapterMode();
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

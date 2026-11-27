import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { SettingsForm } from "@/components/settings/settings-form";
import { PaymentPosStatusPanel } from "@/components/settings/payment-pos-status";
import { ModuleLocked } from "@/components/module-locked";
import { Alert } from "@/components/ui/alert";
import { listPaymentProviders } from "@/lib/payments/provider";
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
    return <ModuleLocked />;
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
      <PaymentPosStatusPanel
        providers={paymentProviders}
        posMode={posMode}
        posExportConfigured={posExportConfigured}
      />
    </div>
  );
}

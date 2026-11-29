import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { LiveFloorView } from "@/components/floor-plans/live-floor-view";
import { Alert } from "@/components/ui/alert";
import { requireSession } from "@/lib/auth/dal";
import { redactFloorSnapshotAmounts } from "@/lib/auth/redact-money";
import { canViewBillTotals } from "@/lib/auth/roles";
import { getFloorSnapshot } from "@/lib/floor-plans/repository";
import { canAccessModule } from "@/lib/modules/access";
import { counterPaymentMethods } from "@/lib/payments/methods";

export const dynamic = "force-dynamic";

export default async function FloorPage() {
  const session = await requireSession();
  if (!canAccessModule(session.role, "floor")) {
    notFound();
  }

  const t = await getTranslations("floorView");
  const locale = await getLocale();

  let snapshot: Awaited<ReturnType<typeof getFloorSnapshot>>;
  try {
    const fullSnapshot = await getFloorSnapshot(session.restaurant.id);
    snapshot = canViewBillTotals(session.role)
      ? fullSnapshot
      : redactFloorSnapshotAmounts(fullSnapshot);
  } catch {
    return <Alert variant="danger">{t("errors.generic")}</Alert>;
  }

  return (
    <LiveFloorView
      snapshot={snapshot}
      tenantId={session.restaurant.id}
      role={session.role}
      moneyLocale={locale.startsWith("fr") ? "fr-CA" : "en-CA"}
      timeZone={session.restaurant.timezone || "UTC"}
      paymentMethods={counterPaymentMethods(
        session.restaurant.payment_methods_enabled,
      )}
    />
  );
}

import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { listKitchenOrders } from "@/lib/kitchen/repository";
import { canAccessModule } from "@/lib/modules/access";
import { KitchenBoard } from "@/components/kitchen/kitchen-board";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";

// Authenticated, tenant-scoped tickets must never be prerendered or cached.
// The service worker only caches public QR menu routes and static assets.
export const dynamic = "force-dynamic";

export default async function KitchenPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "kitchen")) {
    notFound();
  }

  const t = await getTranslations("kitchenDisplay");
  let snapshot: Awaited<ReturnType<typeof listKitchenOrders>> | null = null;

  try {
    snapshot = await listKitchenOrders(session.restaurant.id);
  } catch {
    snapshot = null;
  }

  if (!snapshot) {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  // Keep the board mounted across revalidations: the subscription is keyed to
  // the tenant, and the board adopts new snapshot rows through props.
  return (
    <KitchenBoard
      key={session.restaurant.id}
      snapshot={snapshot}
      tenantId={session.restaurant.id}
      role={session.role}
    />
  );
}

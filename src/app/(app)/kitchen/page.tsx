import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { listKitchenOrders } from "@/lib/kitchen/repository";
import { canAccessModule } from "@/lib/modules/access";
import { KitchenBoard } from "@/components/kitchen/kitchen-board";
import { ModuleLocked } from "@/components/module-locked";
import { Alert } from "@/components/ui/alert";

// Authenticated, tenant-scoped tickets must never be prerendered or cached.
// The service worker only caches public QR menu routes and static assets.
export const dynamic = "force-dynamic";

export default async function KitchenPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "kitchen")) {
    return <ModuleLocked />;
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

  // A revalidated server snapshot remounts the board with fresh source data;
  // local realtime refreshes keep the same key and do not lose their state.
  const boardKey =
    snapshot.orders
      .map((order) => `${order.id}:${order.status}:${order.updated_at}`)
      .join("|") || "empty";

  return (
    <KitchenBoard
      key={boardKey}
      snapshot={snapshot}
      tenantId={session.restaurant.id}
      role={session.role}
    />
  );
}

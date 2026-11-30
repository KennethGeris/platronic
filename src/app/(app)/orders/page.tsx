import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canAccessModule } from "@/lib/modules/access";
import { parseOrderListView } from "@/lib/orders/filters";
import { listOrderCatalog, listOrders } from "@/lib/orders/repository";
import type { OrderableItem, OrderWithItems } from "@/lib/orders/types";
import type { DiningTableRow } from "@/types/database";
import { OrderManager } from "@/components/orders/order-manager";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";

type PageProps = {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function OrdersPage({ searchParams }: PageProps) {
  const session = await requireSession();

  if (!canAccessModule(session.role, "orders")) {
    notFound();
  }

  const t = await getTranslations("orderAdmin");
  const query = await searchParams;
  const view = parseOrderListView(query.view);

  let orders: OrderWithItems[];
  let items: OrderableItem[];
  let tables: DiningTableRow[];

  try {
    [orders, { items, tables }] = await Promise.all([
      listOrders(session.restaurant.id, view),
      listOrderCatalog(session.restaurant.id),
    ]);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <OrderManager
      orders={orders}
      items={items}
      tables={tables}
      role={session.role}
      restaurantId={session.restaurant.id}
      paymentMethods={session.restaurant.payment_methods_enabled ?? [
        "cash",
        "interac",
      ]}
      view={view}
      timeZone={session.restaurant.timezone || "UTC"}
    />
  );
}

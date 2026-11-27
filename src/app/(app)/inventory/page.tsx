import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canManageInventory, canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { listInventory } from "@/lib/inventory/repository";
import { InventoryManager } from "@/components/inventory/inventory-manager";
import { ModuleLocked } from "@/components/module-locked";
import { Alert } from "@/components/ui/alert";

export default async function InventoryPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "inventory")) {
    return <ModuleLocked />;
  }

  const t = await getTranslations("inventoryAdmin");

  let items;
  try {
    items = await listInventory(session.restaurant.id);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <InventoryManager
      items={items}
      canEdit={canManageInventory(session.role)}
      canDelete={canManageRestaurant(session.role)}
    />
  );
}

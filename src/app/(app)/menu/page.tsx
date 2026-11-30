import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canEditMenu } from "@/lib/auth/roles";
import {
  menuStockAvailabilityFromRows,
  type MenuStockAvailability,
} from "@/lib/inventory/menu-availability";
import { listInventory } from "@/lib/inventory/repository";
import { canAccessModule } from "@/lib/modules/access";
import {
  listMenu,
  listMenuIngredientLinks,
  listMenuModifiers,
} from "@/lib/menu/repository";
import { MenuManager } from "@/components/menu/menu-manager";
import { notFound } from "next/navigation";
import { Alert } from "@/components/ui/alert";

export default async function MenuPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "menu")) {
    notFound();
  }

  const t = await getTranslations("menuAdmin");

  let data;
  let modifiers;
  let inventory;
  let links;
  try {
    [data, modifiers, inventory, links] = await Promise.all([
      listMenu(session.restaurant.id),
      listMenuModifiers(session.restaurant.id),
      listInventory(session.restaurant.id),
      listMenuIngredientLinks(session.restaurant.id),
    ]);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  const availability: MenuStockAvailability = menuStockAvailabilityFromRows(
    links,
    inventory,
  );

  return (
    <MenuManager
      categories={data.categories}
      items={data.items}
      modifiers={modifiers}
      inventory={inventory}
      itemLinks={links.itemLinks}
      modifierLinks={links.modifierLinks}
      availability={availability}
      defaultTaxRateBps={session.restaurant.default_tax_rate_bps}
      canEdit={canEditMenu(session.role)}
    />
  );
}

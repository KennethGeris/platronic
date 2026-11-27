import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canEditMenu } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { listMenu, listMenuModifiers } from "@/lib/menu/repository";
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
  try {
    [data, modifiers] = await Promise.all([
      listMenu(session.restaurant.id),
      listMenuModifiers(session.restaurant.id),
    ]);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <MenuManager
      categories={data.categories}
      items={data.items}
      modifiers={modifiers}
      defaultTaxRateBps={session.restaurant.default_tax_rate_bps}
      canEdit={canEditMenu(session.role)}
    />
  );
}

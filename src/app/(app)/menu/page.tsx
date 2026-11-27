import { getTranslations } from "next-intl/server";
import { requireSession } from "@/lib/auth/dal";
import { canEditMenu } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { listMenu } from "@/lib/menu/repository";
import { MenuManager } from "@/components/menu/menu-manager";
import { ModuleLocked } from "@/components/module-locked";
import { Alert } from "@/components/ui/alert";

export default async function MenuPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "menu")) {
    return <ModuleLocked />;
  }

  const t = await getTranslations("menuAdmin");

  let data;
  try {
    data = await listMenu(session.restaurant.id);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  return (
    <MenuManager
      categories={data.categories}
      items={data.items}
      canEdit={canEditMenu(session.role)}
    />
  );
}

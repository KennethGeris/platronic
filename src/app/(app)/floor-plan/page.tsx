import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { FloorPlanEditor } from "@/components/floor-plans/floor-plan-editor";
import { Alert } from "@/components/ui/alert";
import { requireSession } from "@/lib/auth/dal";
import { canEditFloorPlan } from "@/lib/auth/roles";
import { getAppOriginFromHeaders } from "@/lib/app-url";
import { getFloorSnapshot } from "@/lib/floor-plans/repository";
import { canAccessModule } from "@/lib/modules/access";

export default async function FloorPlanPage() {
  const session = await requireSession();
  if (
    !canAccessModule(session.role, "floorPlan") ||
    !canEditFloorPlan(session.role)
  ) {
    notFound();
  }

  const t = await getTranslations("floorPlanAdmin");

  let snapshot: Awaited<ReturnType<typeof getFloorSnapshot>>;
  let appUrl: string;
  try {
    [snapshot, appUrl] = await Promise.all([
      getFloorSnapshot(session.restaurant.id),
      getAppOriginFromHeaders(),
    ]);
  } catch {
    return <Alert variant="danger">{t("errors.generic")}</Alert>;
  }

  return (
    <FloorPlanEditor
      snapshot={snapshot}
      canEdit
      restaurantName={session.restaurant.name}
      restaurantSlug={session.restaurant.slug}
      appUrl={appUrl}
    />
  );
}

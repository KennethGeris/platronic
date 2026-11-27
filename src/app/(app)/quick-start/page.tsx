import { getTranslations } from "next-intl/server";
import * as QRCode from "qrcode";
import { redirect } from "next/navigation";
import { QuickStartChecklist } from "@/components/quick-start/quick-start-checklist";
import { Alert } from "@/components/ui/alert";
import { getAppOriginFromHeaders } from "@/lib/app-url";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant, landingPathForRole } from "@/lib/auth/roles";
import { listMenu } from "@/lib/menu/repository";
import { getQuickStartProgress } from "@/lib/quick-start/progress";
import { createClient } from "@/lib/supabase/server";
import { listTables } from "@/lib/tables/repository";
import { buildTableQrUrl } from "@/lib/tables/schemas";

export default async function QuickStartPage() {
  const session = await requireSession();
  if (!canManageRestaurant(session.role)) {
    redirect(landingPathForRole(session.role));
  }

  const t = await getTranslations("quickStart");
  const setup = await getTranslations("setup");
  const restaurantId = session.restaurant.id;

  let menuCount = 0;
  let tables: Awaited<ReturnType<typeof listTables>> = [];
  let orderCount = 0;

  try {
    const [menu, tableRows] = await Promise.all([
      listMenu(restaurantId),
      listTables(restaurantId),
    ]);
    const supabase = await createClient();
    const orderResult = await supabase
      .from("orders")
      .select("id")
      .eq("restaurant_id", restaurantId)
      .limit(1);
    if (orderResult.error) {
      throw new Error(orderResult.error.message);
    }

    menuCount = menu.items.length;
    tables = tableRows;
    orderCount = orderResult.data?.length ?? 0;
  } catch {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
        <Alert variant="warning">
          <p className="font-semibold">{setup("title")}</p>
          <p className="mt-1">{setup("body")}</p>
        </Alert>
      </div>
    );
  }

  const progress = getQuickStartProgress({
    hasRestaurant: true,
    menuCount,
    tableCount: tables.length,
    orderCount,
    isPublished: session.restaurant.is_published,
  });

  const qrTable = tables.find((table) => table.status !== "inactive");
  let qr: { label: string; url: string; dataUrl: string } | null = null;

  if (qrTable && session.restaurant.is_published) {
    try {
      const appUrl = await getAppOriginFromHeaders();
      const url = buildTableQrUrl(
        appUrl,
        session.restaurant.slug,
        qrTable.qr_token,
      );
      qr = {
        label: qrTable.label,
        url,
        dataUrl: await QRCode.toDataURL(url, {
          errorCorrectionLevel: "M",
          margin: 1,
          width: 320,
        }),
      };
    } catch {
      qr = null;
    }
  }

  return (
    <QuickStartChecklist
      restaurantName={session.restaurant.name}
      menuCount={menuCount}
      tableCount={tables.length}
      progress={progress}
      qr={qr}
    />
  );
}

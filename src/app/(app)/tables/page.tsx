import { getTranslations } from "next-intl/server";
import * as QRCode from "qrcode";
import { TableManager } from "@/components/tables/table-manager";
import { Alert } from "@/components/ui/alert";
import { notFound } from "next/navigation";
import { getAppOriginFromHeaders } from "@/lib/app-url";
import { requireSession } from "@/lib/auth/dal";
import { canManageRestaurant } from "@/lib/auth/roles";
import { canAccessModule } from "@/lib/modules/access";
import { buildTableQrUrl } from "@/lib/tables/schemas";
import { listTables } from "@/lib/tables/repository";
import type { PrintableTable } from "@/lib/tables/types";

export default async function TablesPage() {
  const session = await requireSession();

  if (!canAccessModule(session.role, "tables")) {
    notFound();
  }

  const t = await getTranslations("tablesAdmin");

  let tables;
  try {
    tables = await listTables(session.restaurant.id);
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }

  let appUrl: string;
  try {
    appUrl = await getAppOriginFromHeaders();
  } catch {
    return <Alert variant="danger">{t("loadError")}</Alert>;
  }
  const activeTables = tables.filter((table) => table.status !== "inactive");

  const qrCodes: PrintableTable[] = await Promise.all(
    activeTables.map(async (table) => {
      const qrUrl = buildTableQrUrl(
        appUrl,
        session.restaurant.slug,
        table.qr_token,
      );
      return {
        id: table.id,
        label: table.label,
        seats: table.seats,
        qrToken: table.qr_token,
        qrUrl,
        qrDataUrl: await QRCode.toDataURL(qrUrl, {
          errorCorrectionLevel: "M",
          margin: 1,
          width: 320,
        }),
      };
    }),
  );

  return (
    <TableManager
      tables={tables}
      qrCodes={qrCodes}
      canEdit={canManageRestaurant(session.role)}
      restaurantName={session.restaurant.name}
    />
  );
}

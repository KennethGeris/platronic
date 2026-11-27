import { getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PaymentProviderStatus } from "@/lib/payments/provider";
import type { PosAdapterMode } from "@/lib/pos/types";

type Props = {
  providers: readonly PaymentProviderStatus[];
  posMode: PosAdapterMode;
  posExportConfigured: boolean;
};

/** Read-only env status. Secret values never reach this component. */
export async function PaymentPosStatusPanel({
  providers,
  posMode,
  posExportConfigured,
}: Props) {
  const t = await getTranslations("paymentsUi");

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <CardDescription>{t("subtitle")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">{t("providersTitle")}</h3>
          <ul className="space-y-2">
            {providers.map((provider) => (
              <li
                key={provider.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm"
              >
                <span className="font-medium">
                  {t(`providers.${provider.id}`)}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <Badge variant="neutral">
                    {t(provider.mode === "counter" ? "counter" : "gateway")}
                  </Badge>
                  <Badge variant={provider.configured ? "success" : "warning"}>
                    {t(provider.configured ? "configured" : "notConfigured")}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold">{t("posTitle")}</h3>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
            <span className="font-medium">
              {t(posMode === "export" ? "posModeExport" : "posModeDemo")}
            </span>
            <Badge variant="primary">{t("posMode")}</Badge>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
            <span>{t("exportDestination")}</span>
            <Badge variant={posExportConfigured ? "success" : "neutral"}>
              {t(
                posExportConfigured
                  ? "exportDestinationConfigured"
                  : "exportDestinationMissing",
              )}
            </Badge>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">{t("counterOnlyHint")}</p>
      </CardContent>
    </Card>
  );
}

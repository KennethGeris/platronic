"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { Printer } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { PrintableTable } from "@/lib/tables/types";

const printStyles = `
  @media print {
    header, nav, aside, .tables-admin-print-hide, .tables-qr-actions {
      display: none !important;
    }
    main {
      max-width: none !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    body {
      background: #fff !important;
    }
    .tables-qr-sheet {
      display: block !important;
    }
    .tables-qr-card {
      break-inside: avoid;
      border-color: #000 !important;
    }
  }
`;

type Props = {
  tables: PrintableTable[];
  restaurantName: string;
};

export function QrSheet({ tables, restaurantName }: Props) {
  const t = useTranslations("tablesAdmin");

  return (
    <section className="tables-qr-sheet space-y-3">
      <style dangerouslySetInnerHTML={{ __html: printStyles }} />
      <div className="tables-qr-actions flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("qrSheetTitle")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("qrSheetHint", { restaurant: restaurantName })}
          </p>
        </div>
        {tables.length > 0 ? (
          <Button type="button" onClick={() => window.print()}>
            <Printer className="size-4" />
            {t("printSheet")}
          </Button>
        ) : null}
      </div>

      {tables.length === 0 ? (
        <Alert>{t("noQrTables")}</Alert>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3 print:gap-6">
          {tables.map((table) => (
            <article
              key={table.id}
              className="tables-qr-card space-y-2 rounded-lg border border-border bg-card p-4 text-center"
            >
              <Image
                src={table.qrDataUrl}
                alt={t("qrFor", { table: table.label })}
                width={176}
                height={176}
                unoptimized
                className="mx-auto size-44"
              />
              <p className="font-semibold">{table.label}</p>
              <p className="break-all text-xs text-muted-foreground">
                {table.qrUrl}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

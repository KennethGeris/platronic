"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { localizedText } from "@/lib/i18n/localized";
import { formatCurrency } from "@/lib/money";
import {
  REPORT_RANGES,
  REPORT_SORTS,
  type ReportRange,
  type ReportSort,
  type ReportSummary,
} from "@/lib/reports/types";

type Props = {
  summary: ReportSummary;
  range: ReportRange;
  sort: ReportSort;
  locale: string;
};

function formatDateRange(from: string, to: string, locale: string): string {
  const formatter = new Intl.DateTimeFormat(locale === "fr" ? "fr-CA" : "en-CA", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `${formatter.format(new Date(from))} – ${formatter.format(new Date(to))}`;
}

export function ReportsDashboard({ summary, range, sort, locale }: Props) {
  const t = useTranslations("reportsUi");
  const rangeT = useTranslations("reportsUi.ranges");
  const sortT = useTranslations("reportsUi.sorts");
  const methodT = useTranslations("reportsUi.methods");

  const money = (cents: number) =>
    formatCurrency(cents, locale === "fr" ? "fr-CA" : "en-CA");

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        <nav
          aria-label={t("rangeLabel")}
          className="flex flex-wrap gap-1 rounded-md border border-border bg-muted p-1"
        >
          {REPORT_RANGES.map((option) => (
            <Link
              key={option}
              href={`/reports?range=${option}&sort=${sort}`}
              aria-current={option === range ? "page" : undefined}
              className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${
                option === range
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {rangeT(option)}
            </Link>
          ))}
        </nav>
      </header>

      <p className="text-sm text-muted-foreground">
        {t("period")}: {formatDateRange(summary.from, summary.to, locale)}
      </p>

      {summary.paidOrderCount === 0 && summary.orderCount > 0 ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {t("noPaidOrdersHint")}
        </p>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("ordersPlaced")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">
            {summary.orderCount}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("openOrders")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">
            {summary.openOrderCount}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("paidOrders")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">
            {summary.paidOrderCount}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("grossSales")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">
            {money(summary.grossSalesCents)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("taxCollected")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">
            {money(summary.taxCollectedCents)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium text-muted-foreground">
              {t("tipsCollected")}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">
            {money(summary.tipsCollectedCents)}
          </CardContent>
        </Card>
      </section>

      <section className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("salesByMethod")}</CardTitle>
          </CardHeader>
          <CardContent>
            {summary.salesByMethod.every((entry) => entry.amountCents === 0) ? (
              <p className="text-sm text-muted-foreground">{t("noSales")}</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {summary.salesByMethod.map((entry) => (
                  <li
                    key={entry.method}
                    className="flex items-center justify-between gap-4 py-2"
                  >
                    <span>{methodT(entry.method)}</span>
                    <span className="font-semibold tabular-nums">
                      {money(entry.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle>{t("menuItemMetrics")}</CardTitle>
            <nav
              aria-label={t("sortLabel")}
              className="flex flex-wrap gap-1 rounded-md border border-border bg-muted p-1"
            >
              {REPORT_SORTS.map((option) => (
                <Link
                  key={option}
                  href={`/reports?range=${range}&sort=${option}`}
                  aria-current={option === sort ? "page" : undefined}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    option === sort
                      ? "bg-card text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {sortT(option)}
                </Link>
              ))}
            </nav>
          </CardHeader>
          <CardContent>
            {summary.menuItemMetrics.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noTopItems")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="pb-2 pr-4 font-medium">{t("itemColumn")}</th>
                      <th className="pb-2 pr-4 text-right font-medium">
                        {t("soldColumn")}
                      </th>
                      <th className="pb-2 pr-4 text-right font-medium">
                        {t("ordersColumn")}
                      </th>
                      <th className="pb-2 text-right font-medium">
                        {t("revenueColumn")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.menuItemMetrics.map((item, index) => (
                      <tr key={item.id} className="border-t border-border">
                        <td className="py-2 pr-4">
                          <span className="mr-2 text-muted-foreground">
                            #{index + 1}
                          </span>
                          <span className="font-medium">
                            {localizedText(
                              item.nameEn,
                              item.nameFr,
                              locale === "fr",
                            )}
                          </span>
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {item.orderCount}
                        </td>
                        <td className="py-2 text-right font-semibold tabular-nums">
                          {money(item.revenueCents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("tableActivity")}</CardTitle>
          </CardHeader>
          <CardContent>
            {summary.tableMetrics.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("noTableActivity")}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="pb-2 pr-4 font-medium">
                        {t("tableColumn")}
                      </th>
                      <th className="pb-2 pr-4 text-right font-medium">
                        {t("seatingsColumn")}
                      </th>
                      <th className="pb-2 pr-4 text-right font-medium">
                        {t("reservationsColumn")}
                      </th>
                      <th className="pb-2 pr-4 text-right font-medium">
                        {t("avgStayColumn")}
                      </th>
                      <th className="pb-2 text-right font-medium">
                        {t("totalStayColumn")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.tableMetrics.map((table) => (
                      <tr key={table.id} className="border-t border-border">
                        <td className="py-2 pr-4 font-medium">{table.label}</td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {table.sessionCount}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {table.reservationCount}
                        </td>
                        <td className="py-2 pr-4 text-right tabular-nums">
                          {table.averageStayMinutes === null
                            ? "—"
                            : t("minutes", { count: table.averageStayMinutes })}
                        </td>
                        <td className="py-2 text-right font-semibold tabular-nums">
                          {t("minutes", { count: table.totalStayMinutes })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>
            {t("lowStock")} ({summary.lowStock.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {summary.lowStock.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noLowStock")}</p>
          ) : (
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {summary.lowStock.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2"
                >
                  <span className="truncate">{item.name}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {t("atOrBelow", {
                      quantity: item.quantity,
                      threshold: item.low_stock_threshold,
                      unit: item.unit,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

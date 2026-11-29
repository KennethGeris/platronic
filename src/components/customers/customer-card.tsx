"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  CustomerView,
  LoyaltyTransactionView,
} from "@/lib/customers/types";
import { CustomerForm } from "./customer-form";
import { LoyaltyForm } from "./loyalty-form";

export function CustomerCard({
  customer,
  transactions,
  canEdit,
  canManuallyCorrect,
  timeZone,
}: {
  customer: CustomerView;
  transactions: LoyaltyTransactionView[];
  canEdit: boolean;
  canManuallyCorrect: boolean;
  timeZone: string;
}) {
  const t = useTranslations("customersUi");
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const intlLocale = locale.startsWith("fr") ? "fr-CA" : "en-CA";
  const numberFormat = new Intl.NumberFormat(intlLocale);
  const dateFormat = new Intl.DateTimeFormat(intlLocale, {
    dateStyle: "medium",
    timeZone: timeZone || "UTC",
  });

  function formatDelta(value: number): string {
    return value > 0 ? `+${numberFormat.format(value)}` : numberFormat.format(value);
  }

  const pointVariant =
    customer.loyaltyPoints < 0
      ? "danger"
      : customer.loyaltyPoints > 0
        ? "primary"
        : "neutral";

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="space-y-2">
          <CardTitle className="text-lg">{customer.name}</CardTitle>
          <Badge variant={pointVariant}>
            {t("balance", { count: customer.loyaltyPoints })}
          </Badge>
        </div>
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title={t("edit")}
            onClick={() => setEditing((value) => !value)}
          >
            <Pencil className="size-4" />
            <span className="sr-only">{t("edit")}</span>
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {editing && canEdit ? (
          <CustomerForm customer={customer} onDone={() => setEditing(false)} />
        ) : (
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                {t("email")}
              </dt>
              <dd className="break-all">
                {customer.email ? (
                  <a
                    href={`mailto:${customer.email}`}
                    className="text-primary hover:underline"
                  >
                    {customer.email}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                {t("phone")}
              </dt>
              <dd>
                {customer.phone ? (
                  <a
                    href={`tel:${customer.phone}`}
                    className="text-primary hover:underline"
                  >
                    {customer.phone}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            {customer.notes ? (
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold text-muted-foreground">
                  {t("notes")}
                </dt>
                <dd className="whitespace-pre-wrap">{customer.notes}</dd>
              </div>
            ) : null}
          </dl>
        )}

        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold">{t("recentActivity")}</h3>
          {transactions.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("noActivity")}</p>
          ) : (
            <ul className="space-y-2">
              {transactions.slice(0, 5).map((transaction) => (
                <li
                  key={transaction.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs"
                >
                  <span className="font-semibold tabular-nums">
                    {formatDelta(transaction.pointsDelta)}
                  </span>
                  <span className="min-w-0 flex-1 text-muted-foreground">
                    {transaction.reason}
                  </span>
                  <time
                    dateTime={transaction.createdAt}
                    className="text-muted-foreground"
                  >
                    {dateFormat.format(new Date(transaction.createdAt))}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>

        {canEdit ? (
          <details className="border-t border-border pt-3">
            <summary className={buttonClasses({ size: "sm", variant: "outline" })}>
              {t("adjustPoints")}
            </summary>
            <div className="mt-2">
              <LoyaltyForm
                customerId={customer.id}
                canManuallyCorrect={canManuallyCorrect}
              />
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

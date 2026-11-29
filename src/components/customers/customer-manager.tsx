"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Search } from "lucide-react";
import { filterCustomers } from "@/lib/customers/schemas";
import type {
  CustomerView,
  LoyaltyTransactionView,
} from "@/lib/customers/types";
import { Alert } from "@/components/ui/alert";
import { buttonClasses } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CustomerCard } from "./customer-card";
import { CustomerForm } from "./customer-form";

export function CustomerManager({
  customers,
  transactions,
  canEdit,
  canManuallyCorrect,
  timeZone,
}: {
  customers: CustomerView[];
  transactions: LoyaltyTransactionView[];
  canEdit: boolean;
  canManuallyCorrect: boolean;
  timeZone: string;
}) {
  const t = useTranslations("customersUi");
  const [query, setQuery] = useState("");
  const visibleCustomers = useMemo(
    () => filterCustomers(customers, query),
    [customers, query],
  );
  const transactionsByCustomer = useMemo(() => {
    const grouped = new Map<string, LoyaltyTransactionView[]>();
    for (const transaction of transactions) {
      const list = grouped.get(transaction.customerId) ?? [];
      list.push(transaction);
      grouped.set(transaction.customerId, list);
    }
    return grouped;
  }, [transactions]);

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {canEdit ? (
          <details className="w-full max-w-xl">
            <summary className={buttonClasses({ size: "sm" })}>
              <Plus className="size-4" />
              {t("addCustomer")}
            </summary>
            <div className="mt-2">
              <CustomerForm />
            </div>
          </details>
        ) : null}
      </header>

      {!canEdit ? <Alert>{t("readOnly")}</Alert> : null}

      <div className="max-w-md space-y-1.5">
        <Label htmlFor="customer-search">{t("searchLabel")}</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="customer-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("searchPlaceholder")}
            className="pl-9"
          />
        </div>
      </div>

      {customers.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {t("empty")}
          </CardContent>
        </Card>
      ) : visibleCustomers.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            {t("noResults")}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleCustomers.map((customer) => (
            <CustomerCard
              key={customer.id}
              customer={customer}
              transactions={transactionsByCustomer.get(customer.id) ?? []}
              canEdit={canEdit}
              canManuallyCorrect={canManuallyCorrect}
              timeZone={timeZone}
            />
          ))}
        </div>
      )}
    </div>
  );
}
